"""Analysis endpoints: financial info extraction, RAG Q&A, comparison, and PDF report."""

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from extractor import (
    EmptyDocumentError,
    ScannedPDFError,
    TesseractUnavailableError,
    extract_document_pages,
)
from models import CompareRequest, QuestionRequest
from services.auth_service import get_current_user
from services.comparison_service import (
    compare_documents_rule_based,
    compare_documents_with_ai,
)
from services.database import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    clear_chat_messages,
    get_document_record,
    list_chat_messages,
    list_document_records,
    try_save_chat_message,
)
from services.financial_extractor import (
    extract_financial_info_rule_based,
    extract_financial_info_with_ai,
)
from services.language_service import resolve_language, summarize_document_text_multilingual
from services.rag_service import RAGServiceError, answer_question, answer_question_multi
from services.report_service import generate_document_report_pdf
from summarizer import (
    GroqConfigurationError,
    SummarizationError,
    summarize_document_text,
)
from utils import resolve_upload_path

router = APIRouter(tags=["Analysis"])


def _safe_extract_pages(file_path: Path):
    """Extract page/section text with consistent HTTP error mapping."""
    try:
        return extract_document_pages(file_path)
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


@router.post("/financial-info/{filename}")
def extract_financial_information(
    filename: str,
    use_ai: bool = Query(
        default=True,
        description="Set false to run deterministic regex extraction without calling Groq.",
    ),
    current_user: dict = Depends(get_current_user),
):
    """Extract structured financial fields from a user-owned document."""
    user_id = str(current_user["user_id"])
    file_path = resolve_upload_path(filename, user_id=user_id)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = _safe_extract_pages(file_path)
    except ScannedPDFError as exc:
        return {
            "filename": filename,
            "file_type": file_type,
            "extraction_status": "ocr_not_supported",
            "message": str(exc),
        }

    if not use_ai:
        result = extract_financial_info_rule_based(pages)
        return {"filename": filename, "file_type": file_type, "extraction_status": "success", **result}

    try:
        result = extract_financial_info_with_ai(pages)
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while extracting financial information.",
        ) from exc

    return {"filename": filename, "file_type": file_type, "extraction_status": "success", **result}


def _enrich_sources_with_original_names(
    sources: list[dict[str, object]],
    name_map: dict[str, str],
) -> list[dict[str, object]]:
    """Replace missing or UUID-fallback original_filename values using MongoDB display names.

    Always preserves `filename` as the internal saved_filename for file access and history.
    """
    enriched: list[dict[str, object]] = []
    for item in sources:
        if not isinstance(item, dict):
            continue
        copy = dict(item)
        saved_key = str(copy.get("saved_filename") or copy.get("filename") or "")
        mapped = (name_map.get(saved_key) or "").strip()
        current_orig = str(copy.get("original_filename") or "").strip()
        if mapped and (not current_orig or current_orig == saved_key):
            copy["original_filename"] = mapped
        elif not current_orig and saved_key:
            copy["original_filename"] = saved_key
        enriched.append(copy)
    return enriched


@router.post("/ask/{filename}")
def ask_document_question(
    filename: str,
    payload: QuestionRequest,
    current_user: dict = Depends(get_current_user),
):
    """Answer a question about one or more user-owned documents using RAG (MiniLM + FAISS + Groq)."""
    user_id = str(current_user["user_id"])
    unique_filenames: list[str] = []
    for candidate in [filename, *payload.additional_filenames]:
        if candidate not in unique_filenames:
            unique_filenames.append(candidate)

    doc_entries: list[dict[str, object]] = []
    primary_file_type = ""
    primary_original_filename = filename
    for doc_name in unique_filenames:
        file_path = resolve_upload_path(doc_name, user_id=user_id)
        file_type = file_path.suffix.lstrip(".").upper()
        if not primary_file_type:
            primary_file_type = file_type

        display_name = doc_name
        try:
            meta = get_document_record(doc_name, user_id=user_id)
            if meta and isinstance(meta.get("original_filename"), str) and meta["original_filename"].strip():
                display_name = meta["original_filename"].strip()
        except (DatabaseConfigurationError, DatabaseConnectionError):
            pass

        if doc_name == filename:
            primary_original_filename = display_name

        try:
            extracted_type, pages = _safe_extract_pages(file_path)
        except ScannedPDFError as exc:
            return {
                "filename": doc_name,
                "original_filename": display_name,
                "file_type": file_type,
                "qa_status": "ocr_not_supported",
                "message": str(exc),
            }

        if doc_name == filename:
            primary_file_type = extracted_type

        doc_entries.append(
            {
                "saved_filename": doc_name,
                "original_filename": display_name,
                "pages": pages,
                "source_mtime": file_path.stat().st_mtime,
            }
        )

    try:
        if len(doc_entries) == 1:
            single = doc_entries[0]
            result = answer_question(
                saved_filename=str(single["saved_filename"]),
                pages=single["pages"],  # type: ignore[arg-type]
                source_mtime=float(single["source_mtime"]),
                question=payload.question.strip(),
                top_k=payload.top_k,
                response_language=payload.response_language,
                user_id=user_id,
                original_filename=str(single["original_filename"]),
            )
        else:
            result = answer_question_multi(
                documents=doc_entries,
                question=payload.question.strip(),
                top_k=payload.top_k,
                response_language=payload.response_language,
                user_id=user_id,
            )
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except RAGServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while answering your question.",
        ) from exc

    # Always enrich returned/persisted sources with MongoDB original_filename while keeping saved_filename intact
    name_map = {
        str(entry["saved_filename"]): str(entry["original_filename"])
        for entry in doc_entries
    }
    enriched_sources = _enrich_sources_with_original_names(
        list(result.get("sources") or []),
        name_map,
    )
    result["sources"] = enriched_sources

    lang_code = "en"
    if isinstance(result.get("response_language"), dict):
        lang_code = str(result["response_language"].get("code") or "en")
    chat_sync = try_save_chat_message(
        saved_filename=filename,
        question=payload.question.strip(),
        answer=str(result.get("answer") or ""),
        language_code=lang_code,
        answer_found=bool(result.get("answer_found", False)),
        sources=enriched_sources,
        user_id=user_id,
    )

    return {
        "filename": filename,
        "original_filename": primary_original_filename,
        "file_type": primary_file_type,
        "qa_status": "success",
        "chat_sync": chat_sync,
        **result,
    }


@router.get("/chat/history/{filename}")
def get_chat_history(
    filename: str,
    limit: int = Query(default=50, ge=1, le=200),
    current_user: dict = Depends(get_current_user),
):
    """Retrieve persisted Q&A chat history for a user-owned document."""
    user_id = str(current_user["user_id"])
    resolve_upload_path(filename, user_id=user_id)
    try:
        messages = list_chat_messages(filename, limit=limit, user_id=user_id)
    except DatabaseConfigurationError as exc:
        return {"filename": filename, "count": 0, "database_status": "not_configured", "message": str(exc), "messages": []}
    except DatabaseConnectionError as exc:
        return {"filename": filename, "count": 0, "database_status": "connection_error", "message": str(exc), "messages": []}

    name_map: dict[str, str] = {}
    try:
        for rec in list_document_records(user_id=user_id):
            saved = rec.get("saved_filename")
            orig = rec.get("original_filename")
            if isinstance(saved, str) and isinstance(orig, str) and orig.strip():
                name_map[saved] = orig.strip()
    except (DatabaseConfigurationError, DatabaseConnectionError):
        pass

    for msg in messages:
        if isinstance(msg, dict) and isinstance(msg.get("sources"), list):
            msg["sources"] = _enrich_sources_with_original_names(msg["sources"], name_map)

    return {"filename": filename, "count": len(messages), "database_status": "connected", "messages": messages}


@router.delete("/chat/history/{filename}")
def delete_chat_history(
    filename: str,
    current_user: dict = Depends(get_current_user),
):
    """Clear persisted Q&A chat history for a user-owned document."""
    user_id = str(current_user["user_id"])
    resolve_upload_path(filename, user_id=user_id)
    try:
        deleted_count = clear_chat_messages(filename, user_id=user_id)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"filename": filename, "status": "cleared", "deleted_count": deleted_count}


@router.post("/compare")
def compare_two_documents(
    payload: CompareRequest,
    use_ai: bool = Query(
        default=True,
        description="Set false to compare deterministically using regex extraction without calling Groq.",
    ),
    current_user: dict = Depends(get_current_user),
):
    """Compare two user-owned financial documents side by side."""
    user_id = str(current_user["user_id"])
    if payload.first_filename == payload.second_filename:
        raise HTTPException(status_code=400, detail="Please choose two different documents to compare.")

    first_path = resolve_upload_path(payload.first_filename, user_id=user_id)
    second_path = resolve_upload_path(payload.second_filename, user_id=user_id)

    try:
        _, first_pages = _safe_extract_pages(first_path)
        _, second_pages = _safe_extract_pages(second_path)
    except ScannedPDFError as exc:
        return {
            "comparison_status": "ocr_not_supported",
            "message": str(exc),
        }

    if not use_ai:
        result = compare_documents_rule_based(
            payload.first_filename,
            first_pages,
            payload.second_filename,
            second_pages,
        )
        return {"comparison_status": "success", **result}

    try:
        result = compare_documents_with_ai(
            payload.first_filename,
            first_pages,
            payload.second_filename,
            second_pages,
        )
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while comparing the documents.",
        ) from exc

    return {"comparison_status": "success", **result}


@router.get("/report/{filename}")
def generate_pdf_report(
    filename: str,
    use_ai: bool = Query(
        default=True,
        description="Set false to generate a rule-based PDF report without calling Groq.",
    ),
    language: str = Query(
        default="en",
        description="Preferred summary language code (e.g. en, te, hi, ta, kn, ml). Note: standard PDF fonts best render Latin scripts.",
    ),
    current_user: dict = Depends(get_current_user),
):
    """Generate and download a formatted PDF report for a user-owned document."""
    user_id = str(current_user["user_id"])
    file_path = resolve_upload_path(filename, user_id=user_id)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = _safe_extract_pages(file_path)
    except ScannedPDFError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    display_name = filename
    try:
        meta = get_document_record(filename, user_id=user_id)
        if meta and isinstance(meta.get("original_filename"), str):
            display_name = str(meta["original_filename"])
    except (DatabaseConfigurationError, DatabaseConnectionError):
        pass

    combined_text = "\n\n".join(page["text"] for page in pages)
    source_pages = [page["label"] for page in pages]

    target_lang = resolve_language(language)
    is_non_english = bool(target_lang and target_lang["code"] != "en")

    if use_ai:
        try:
            if is_non_english:
                summary_resp = summarize_document_text_multilingual(combined_text, target_lang["code"])
            else:
                summary_resp = summarize_document_text(combined_text)
            financial_resp = extract_financial_info_with_ai(pages)
        except GroqConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except SummarizationError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        summary_data = summary_resp["summary"]
        simple_summary = summary_data["simple_summary"]
        fees_and_charges = list(summary_data["fees"]) + list(summary_data["penalties"])
        payment_deadlines = list(summary_data["payment_dates"])
        missing_information = list(summary_data["missing_information"])
        financial_fields = financial_resp["fields"]
        zero_fields = list(financial_resp.get("zero_fields", []))
        terms_and_conditions = list(financial_resp.get("terms_and_conditions", []))
        summary_source = f"Groq AI ({summary_resp['model']})"
    else:
        financial_resp = extract_financial_info_rule_based(pages)
        financial_fields = financial_resp["fields"]
        zero_fields = list(financial_resp.get("zero_fields", []))
        terms_and_conditions = []
        preview = combined_text[:450].strip()
        if len(combined_text) > 450:
            preview += "..."
        simple_summary = (
            "Rule-based report (AI summarization was disabled). "
            f"Document excerpt: {preview}"
        )
        fees_and_charges = []
        for field_key, label in (
            ("processing_fees", "Processing Fees"),
            ("late_payment_charges", "Late Payment Charges"),
        ):
            info = financial_fields[field_key]
            if info["value"] != "Not found":
                fees_and_charges.append(f"{label}: {info['value']} ({info['source']})")

        payment_deadlines = []
        for field_key, label in (("due_dates", "Due Date"), ("renewal_dates", "Renewal Date")):
            info = financial_fields[field_key]
            if info["value"] != "Not found":
                payment_deadlines.append(f"{label}: {info['value']} ({info['source']})")

        missing_information = [
            f"{name.replace('_', ' ').title()}: Not found in the document."
            for name in financial_resp["missing_fields"]
        ]
        summary_source = "Rule-based local extraction (AI disabled)"

    important_observations: list[str] = []
    ocr_pages = [page["label"] for page in pages if page.get("ocr_used")]
    if ocr_pages:
        important_observations.append(
            f"OCR was used to extract text from: {', '.join(ocr_pages)}. Verify figures against the original scan."
        )
    if zero_fields:
        readable_zeros = ", ".join(name.replace("_", " ").title() for name in zero_fields)
        important_observations.append(
            f"Explicit zero values were detected (distinct from missing data) for: {readable_zeros}."
        )
    if financial_resp.get("missing_fields"):
        important_observations.append(
            f"{len(financial_resp['missing_fields'])} of {len(financial_fields)} tracked financial fields were not explicitly found in the document."
        )
    for term_note in terms_and_conditions[:8]:
        important_observations.append(term_note)

    if is_non_english and target_lang and target_lang.get("script") != "Latin":
        important_observations.insert(
            0,
            f"Note: Built-in PDF fonts best render Latin scripts. For full {target_lang['name']} script "
            "display and printing, use the web app's Multilingual Summary & Print view.",
        )

    pdf_bytes = generate_document_report_pdf(
        document_name=display_name,
        file_type=file_type,
        simple_summary=simple_summary,
        financial_fields=financial_fields,
        fees_and_charges=fees_and_charges,
        payment_deadlines=payment_deadlines,
        missing_information=missing_information,
        source_pages=source_pages,
        summary_source=summary_source,
        important_observations=important_observations,
    )

    safe_download_name = f"{Path(filename).stem}_report.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_download_name}"'},
    )
