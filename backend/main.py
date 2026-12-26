"""FastAPI entry point for the AI Personal Finance Document Explainer backend."""

import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from config import (
    get_allowed_origins,
    get_jwt_config_status,
    is_groq_configured,
    is_jwt_configured,
)

logger = logging.getLogger(__name__)
from extractor import (
    EmptyDocumentError,
    ScannedPDFError,
    TesseractUnavailableError,
    extract_document_pages,
    is_tesseract_available,
)
from routers import analysis, auth, documents, finance, language, sessions
from services.auth_service import get_current_user
from services.database import (
    check_database_status,
    close_mongo_client,
    ensure_indexes,
    run_atlas_tls_diagnostic,
    try_save_summary_record,
    try_sync_document_metadata,
    try_update_document_status,
)
from services.language_service import resolve_language, summarize_document_text_multilingual
from summarizer import (
    GroqConfigurationError,
    SummarizationError,
    summarize_document_text,
)
from utils import resolve_upload_path, save_uploaded_file

@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize MongoDB indexes once on startup and close the pooled client on shutdown."""
    jwt_diag = get_jwt_config_status()
    if not jwt_diag["configured"]:
        logger.warning(
            "JWT_SECRET_KEY validation failed: present=%s length_ok=%s "
            "is_placeholder=%s has_wrapping_quotes=%s (requires >= 32 chars, no placeholders)",
            jwt_diag["present"],
            jwt_diag["length_ok"],
            jwt_diag["is_placeholder"],
            jwt_diag["has_wrapping_quotes"],
        )
    else:
        logger.info("JWT_SECRET_KEY validated successfully.")
    idx_status = ensure_indexes()
    logger.info("Startup MongoDB index check status=%s", idx_status.get("status"))
    if idx_status.get("status") == "unavailable":
        run_atlas_tls_diagnostic()
    try:
        yield
    finally:
        close_mongo_client()


app = FastAPI(
    title="AI Personal Finance Document Explainer API",
    description=(
        "Backend API for uploading, extracting, translating, reading aloud (TTS), "
        "summarizing, analyzing, comparing, budgeting, scoring, querying (RAG), "
        "and reporting on personal finance documents."
    ),
    version="2.0.0",
    lifespan=lifespan,
)

# Enable CORS for origins configured via ALLOWED_ORIGINS (or local dev defaults)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-TTS-Engine", "X-TTS-Voice", "X-TTS-Language"],
)

# Register modular routers
app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(analysis.router)
app.include_router(language.router)
app.include_router(finance.router)
app.include_router(sessions.router)


@app.get("/", tags=["Health"])
def read_root():
    """Root endpoint to confirm the API server is running."""
    return "AI Personal Finance Document Explainer is running"


@app.get("/health", tags=["Health"])
def health_check():
    """Health check endpoint reporting server status and external service readiness."""
    return {
        "status": "ok",
        "services": {
            "groq_configured": is_groq_configured(),
            "jwt_configured": is_jwt_configured(),
            "tesseract_available": is_tesseract_available(),
            "mongodb": check_database_status(),
        },
    }


@app.post("/upload", tags=["Documents"])
async def upload_document(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    """Upload a PDF, DOCX, JPG, JPEG, or PNG document (max 10 MB) into the authenticated user's storage."""
    user_id = str(current_user["user_id"])
    saved = await save_uploaded_file(file, user_id=user_id)
    db_sync = try_sync_document_metadata(
        original_filename=str(saved["original_filename"]),
        saved_filename=str(saved["saved_filename"]),
        file_type=str(saved["file_type"]),
        file_size_bytes=int(saved["file_size_bytes"]),
        processing_status="uploaded",
        user_id=user_id,
    )
    return {
        "original_filename": saved["original_filename"],
        "saved_filename": saved["saved_filename"],
        "file_type": saved["file_type"],
        "file_size_bytes": saved["file_size_bytes"],
        "upload_status": saved["upload_status"],
        "database_sync": db_sync,
    }


@app.post("/extract/{filename}", tags=["Extraction"])
def extract_text(
    filename: str,
    current_user: dict = Depends(get_current_user),
):
    """Extract text (and page/section references) from an uploaded file owned by the authenticated user."""
    user_id = str(current_user["user_id"])
    file_path = resolve_upload_path(filename, user_id=user_id)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        try_update_document_status(filename, "ocr_not_supported", user_id=user_id)
        return {
            "filename": filename,
            "file_type": file_type,
            "extracted_text": "",
            "pages": [],
            "extraction_status": "ocr_not_supported",
            "message": str(exc),
        }
    except EmptyDocumentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TesseractUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while extracting text from the document.",
        ) from exc

    extracted_text = "\n\n".join(page["text"] for page in pages)
    db_sync = try_update_document_status(filename, "extracted", user_id=user_id)
    return {
        "filename": filename,
        "file_type": file_type,
        "extracted_text": extracted_text,
        "pages": pages,
        "extraction_status": "success",
        "database_sync": db_sync,
    }


@app.post("/summarize/{filename}", tags=["Analysis"])
def summarize_document(
    filename: str,
    language: str = Query(
        default="en",
        description="Preferred summary language code (e.g. en, te, hi, ta, kn, ml).",
    ),
    style: str = Query(
        default="detailed",
        pattern="^(simple|detailed)$",
        description="Explanation style: 'simple' (Explain in Simple Words) or 'detailed'.",
    ),
    current_user: dict = Depends(get_current_user),
):
    """Extract text from a user-owned document and summarize it with Groq in the selected language and style."""
    user_id = str(current_user["user_id"])
    file_path = resolve_upload_path(filename, user_id=user_id)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        try_update_document_status(filename, "ocr_not_supported", user_id=user_id)
        return {
            "filename": filename,
            "file_type": file_type,
            "summarization_status": "ocr_not_supported",
            "message": str(exc),
        }
    except EmptyDocumentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TesseractUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while extracting text from the document.",
        ) from exc

    extracted_text = "\n\n".join(page["text"] for page in pages)
    target_lang = resolve_language(language)
    lang_code = target_lang["code"] if target_lang else "en"
    try:
        if lang_code != "en" or style == "simple":
            result = summarize_document_text_multilingual(extracted_text, lang_code, style=style)
        else:
            result = summarize_document_text(extracted_text)
            result["explanation_style"] = "detailed"
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while summarizing the document.",
        ) from exc

    db_sync = try_save_summary_record(
        saved_filename=filename,
        model=str(result["model"]),
        summary=result["summary"],
        user_id=user_id,
    )
    if db_sync["status"] == "saved":
        try_update_document_status(filename, "summarized", user_id=user_id)

    return {
        "filename": filename,
        "file_type": file_type,
        "summarization_status": "success",
        "database_sync": db_sync,
        **result,
    }
