"""Document management endpoints: multiple upload, list, details, history, and delete."""

from datetime import datetime, timezone

from fastapi import APIRouter, File, HTTPException, UploadFile

from config import ALLOWED_EXTENSIONS, UPLOAD_DIR
from services.database import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    delete_document_record,
    get_document_record,
    get_summary_history,
    list_document_records,
    try_sync_document_metadata,
)
from services.rag_service import delete_vector_index
from utils import resolve_upload_path, save_uploaded_file

router = APIRouter(tags=["Documents"])


@router.post("/upload/multiple")
async def upload_multiple_documents(files: list[UploadFile] = File(...)):
    """Upload multiple PDF, DOCX, JPG, JPEG, or PNG files (max 10 MB each)."""
    if not files:
        raise HTTPException(status_code=400, detail="No files provided.")

    results: list[dict[str, object]] = []
    succeeded = 0
    failed = 0

    for file in files:
        try:
            saved = await save_uploaded_file(file)
            db_sync = try_sync_document_metadata(
                original_filename=str(saved["original_filename"]),
                saved_filename=str(saved["saved_filename"]),
                file_type=str(saved["file_type"]),
                file_size_bytes=int(saved["file_size_bytes"]),
                processing_status="uploaded",
            )
            saved["database_sync"] = db_sync
            results.append(saved)
            succeeded += 1
        except HTTPException as exc:
            failed += 1
            results.append(
                {
                    "original_filename": file.filename or "unknown",
                    "upload_status": "failed",
                    "status_code": exc.status_code,
                    "detail": exc.detail,
                }
            )
        finally:
            try:
                await file.close()
            except Exception:
                pass

    status_label = "success" if failed == 0 else ("partial_success" if succeeded > 0 else "failed")
    return {
        "upload_status": status_label,
        "total_files": len(files),
        "succeeded": succeeded,
        "failed": failed,
        "results": results,
    }


@router.get("/documents")
def list_documents():
    """List uploaded documents from backend/uploads merged with MongoDB metadata when available."""
    db_status = {"status": "connected", "message": "Loaded metadata from MongoDB."}
    db_records_by_name: dict[str, dict[str, object]] = {}

    try:
        for rec in list_document_records():
            name = rec.get("saved_filename")
            if isinstance(name, str):
                db_records_by_name[name] = rec
    except DatabaseConfigurationError as exc:
        db_status = {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        db_status = {"status": "connection_error", "message": str(exc)}

    documents: list[dict[str, object]] = []
    for entry in sorted(UPLOAD_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not entry.is_file() or entry.suffix.lower() not in ALLOWED_EXTENSIONS:
            continue
        stat = entry.stat()
        meta = db_records_by_name.get(entry.name, {})
        documents.append(
            {
                "saved_filename": entry.name,
                "original_filename": meta.get("original_filename", entry.name),
                "file_type": entry.suffix.lstrip(".").upper(),
                "file_size_bytes": stat.st_size,
                "uploaded_at": meta.get(
                    "uploaded_at",
                    datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
                ),
                "processing_status": meta.get("processing_status", "uploaded"),
            }
        )

    return {
        "count": len(documents),
        "database_status": db_status,
        "documents": documents,
    }


@router.get("/documents/{filename}")
def get_document_details(filename: str):
    """Retrieve details for a single uploaded document."""
    file_path = resolve_upload_path(filename)
    stat = file_path.stat()

    meta: dict[str, object] | None = None
    db_status = {"status": "connected", "message": "Loaded metadata from MongoDB."}
    try:
        meta = get_document_record(filename)
        if meta is None:
            db_status = {"status": "not_found_in_db", "message": "No MongoDB metadata record exists for this file yet."}
    except DatabaseConfigurationError as exc:
        db_status = {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        db_status = {"status": "connection_error", "message": str(exc)}

    return {
        "saved_filename": filename,
        "original_filename": (meta or {}).get("original_filename", filename),
        "file_type": file_path.suffix.lstrip(".").upper(),
        "file_size_bytes": stat.st_size,
        "uploaded_at": (meta or {}).get(
            "uploaded_at",
            datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        ),
        "processing_status": (meta or {}).get("processing_status", "uploaded"),
        "database_status": db_status,
    }


@router.delete("/documents/{filename}")
def delete_document(filename: str):
    """Safely delete an uploaded document, its vector index, and its MongoDB record."""
    file_path = resolve_upload_path(filename)

    try:
        file_path.unlink()
    except OSError as exc:
        raise HTTPException(
            status_code=500,
            detail="Failed to delete the file from the uploads folder.",
        ) from exc

    vector_index_deleted = delete_vector_index(filename)

    db_sync = {"status": "deleted", "message": "Document metadata removed from MongoDB."}
    try:
        existed_in_db = delete_document_record(filename)
        if not existed_in_db:
            db_sync = {"status": "not_found_in_db", "message": "No matching MongoDB record existed."}
    except DatabaseConfigurationError as exc:
        db_sync = {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        db_sync = {"status": "connection_error", "message": str(exc)}

    return {
        "saved_filename": filename,
        "delete_status": "success",
        "vector_index_deleted": vector_index_deleted,
        "database_sync": db_sync,
    }


@router.get("/documents/{filename}/summaries")
def list_document_summaries(filename: str):
    """Retrieve MongoDB summary history for an uploaded document."""
    resolve_upload_path(filename)
    try:
        history = get_summary_history(filename)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return {
        "saved_filename": filename,
        "count": len(history),
        "summaries": history,
    }
