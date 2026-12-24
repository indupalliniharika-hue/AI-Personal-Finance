"""FastAPI entry point for the AI Personal Finance Document Explainer backend."""

from fastapi import FastAPI, File, HTTPException, UploadFile

from config import is_groq_configured
from extractor import (
    EmptyDocumentError,
    ScannedPDFError,
    TesseractUnavailableError,
    extract_document_pages,
    is_tesseract_available,
)
from routers import analysis, documents, sessions
from services.database import (
    check_database_status,
    try_save_summary_record,
    try_sync_document_metadata,
    try_update_document_status,
)
from summarizer import (
    GroqConfigurationError,
    SummarizationError,
    summarize_document_text,
)
from utils import resolve_upload_path, save_uploaded_file

app = FastAPI(
    title="AI Personal Finance Document Explainer API",
    description=(
        "Backend API for uploading, extracting, summarizing, analyzing, comparing, "
        "querying (RAG), and reporting on personal finance documents."
    ),
    version="1.0.0",
)

# Register modular routers
app.include_router(documents.router)
app.include_router(analysis.router)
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
            "tesseract_available": is_tesseract_available(),
            "mongodb": check_database_status(),
        },
    }


@app.post("/upload", tags=["Documents"])
async def upload_document(file: UploadFile = File(...)):
    """Upload a PDF, DOCX, JPG, JPEG, or PNG document (max 10 MB)."""
    saved = await save_uploaded_file(file)
    db_sync = try_sync_document_metadata(
        original_filename=str(saved["original_filename"]),
        saved_filename=str(saved["saved_filename"]),
        file_type=str(saved["file_type"]),
        file_size_bytes=int(saved["file_size_bytes"]),
        processing_status="uploaded",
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
def extract_text(filename: str):
    """Extract text (and page/section references) from an uploaded file in backend/uploads."""
    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        try_update_document_status(filename, "ocr_not_supported")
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
    db_sync = try_update_document_status(filename, "extracted")
    return {
        "filename": filename,
        "file_type": file_type,
        "extracted_text": extracted_text,
        "pages": pages,
        "extraction_status": "success",
        "database_sync": db_sync,
    }


@app.post("/summarize/{filename}", tags=["Analysis"])
def summarize_document(filename: str):
    """Extract text from an uploaded document and summarize it with Groq."""
    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        try_update_document_status(filename, "ocr_not_supported")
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
    try:
        result = summarize_document_text(extracted_text)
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
    )
    if db_sync["status"] == "saved":
        try_update_document_status(filename, "summarized")

    return {
        "filename": filename,
        "file_type": file_type,
        "summarization_status": "success",
        "database_sync": db_sync,
        **result,
    }
