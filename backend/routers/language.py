"""Multilingual endpoints: language registry, detection, translation, term explanation, and TTS prep."""

from fastapi import APIRouter, HTTPException, Query

from extractor import (
    EmptyDocumentError,
    ScannedPDFError,
    TesseractUnavailableError,
    extract_document_pages,
)
from models import ExplainTermRequest, TextLanguageRequest, TranslateRequest, TTSRequest
from services.language_service import (
    build_tts_segments,
    detect_language_of_text,
    explain_financial_term,
    list_supported_languages,
    resolve_language,
    translate_pages_with_ai,
)
from summarizer import GroqConfigurationError, SummarizationError
from utils import resolve_upload_path

router = APIRouter(tags=["Multilingual & TTS"])


def _extract_pages_or_http_error(filename: str):
    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()
    try:
        return file_type, *extract_document_pages(file_path)
    except ScannedPDFError:
        raise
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


@router.get("/languages")
def get_supported_languages():
    """Return the list of supported languages and their TTS BCP-47 locale codes."""
    languages = list_supported_languages()
    return {"count": len(languages), "languages": languages}


@router.post("/detect-language")
def detect_text_language(payload: TextLanguageRequest):
    """Detect the language(s) of arbitrary text, including mixed-language breakdown."""
    return detect_language_of_text(payload.text)


@router.post("/detect-language/{filename}")
def detect_document_language(filename: str):
    """Automatically detect the language(s) of an uploaded document."""
    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()
    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        return {
            "filename": filename,
            "file_type": file_type,
            "detection_status": "ocr_not_supported",
            "message": str(exc),
        }
    except EmptyDocumentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TesseractUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    combined = "\n\n".join(page["text"] for page in pages)
    detection = detect_language_of_text(combined)
    per_page = [
        {
            "page": page["page"],
            "label": page["label"],
            **detect_language_of_text(page["text"]),
        }
        for page in pages
    ]
    return {
        "filename": filename,
        "file_type": file_type,
        "detection_status": "success",
        **detection,
        "page_languages": per_page,
    }


@router.post("/translate/{filename}")
def translate_document(filename: str, payload: TranslateRequest):
    """Translate extracted document text into the target language, preserving original text."""
    lang_info = resolve_language(payload.target_language)
    if lang_info is None:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported language '{payload.target_language}'. Call GET /languages for supported codes.",
        )

    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()
    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        return {
            "filename": filename,
            "file_type": file_type,
            "translation_status": "ocr_not_supported",
            "message": str(exc),
        }
    except EmptyDocumentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TesseractUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        result = translate_pages_with_ai(pages, lang_info["code"])
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "filename": filename,
        "file_type": file_type,
        **result,
    }


@router.post("/explain-term")
def explain_term_endpoint(payload: ExplainTermRequest):
    """Explain a complex financial term in simple everyday target language with an example."""
    try:
        return explain_financial_term(
            term=payload.term,
            target_language=payload.language,
            context=payload.context or "",
        )
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/tts/prepare/{filename}")
def prepare_document_tts(
    filename: str,
    payload: TTSRequest | None = None,
    translate_to: str | None = Query(
        default=None,
        description="Optional language code to translate text before preparing TTS segments.",
    ),
):
    """Prepare section-by-section Text-to-Speech segments for accessible reading and highlighting."""
    req = payload or TTSRequest()
    target_lang = translate_to or req.language

    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()
    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        return {
            "filename": filename,
            "file_type": file_type,
            "tts_status": "ocr_not_supported",
            "message": str(exc),
        }
    except EmptyDocumentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TesseractUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    # Use caller-provided translated pages directly if supplied, else optionally translate
    effective_pages = pages
    mode = "original"
    translation_notes = ""

    if req.override_text and req.override_text.strip():
        effective_pages = [{"page": 1, "label": req.override_label or "Translated Document", "text": req.override_text.strip()}]
        mode = "custom_text"
    elif req.translate and target_lang:
        lang_info = resolve_language(target_lang)
        if lang_info is None:
            raise HTTPException(status_code=400, detail=f"Unsupported language '{target_lang}'.")
        try:
            translated = translate_pages_with_ai(pages, lang_info["code"])
        except GroqConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except SummarizationError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
        effective_pages = [
            {
                "page": p["page"],
                "label": p["label"],
                "text": p["translated_text"] or p["original_text"],
            }
            for p in translated["pages"]
        ]
        translation_notes = translated.get("translation_notes", "")
        mode = "translated"

    tts_data = build_tts_segments(
        effective_pages,
        language_code=target_lang if (req.translate or req.override_text) else req.language,
    )
    return {
        "filename": filename,
        "file_type": file_type,
        "tts_status": "success",
        "mode": mode,
        "translation_notes": translation_notes,
        **tts_data,
    }
