"""MongoDB integration for document metadata, summary history, and user sessions."""

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from pymongo import DESCENDING, MongoClient
from pymongo.database import Database
from pymongo.errors import ConfigurationError, PyMongoError

from config import get_mongo_db_name, get_mongo_uri, is_placeholder


class DatabaseConfigurationError(Exception):
    """Raised when MONGO_URI is missing or still set to a placeholder."""


class DatabaseConnectionError(Exception):
    """Raised when MongoDB cannot be reached or rejects a database operation."""


def _utc_now() -> datetime:
    """Return current UTC timestamp."""
    return datetime.now(timezone.utc)


def _get_database(*, ping: bool = False) -> tuple[MongoClient, Database]:
    """Create a MongoClient targeting the configured database with realistic Atlas timeouts.

    Set ping=True for explicit health checks; regular CRUD operations rely on PyMongo's
    server selection directly to avoid a redundant round-trip.
    Never includes the raw connection URI or credentials in error messages.
    """
    uri = get_mongo_uri()
    if is_placeholder(uri):
        raise DatabaseConfigurationError(
            "MongoDB is not configured. Add your real MONGO_URI to backend/.env."
        )

    db_name = get_mongo_db_name()
    try:
        client: MongoClient = MongoClient(
            uri,
            serverSelectionTimeoutMS=5000,
            connectTimeoutMS=5000,
            socketTimeoutMS=8000,
        )
        if ping:
            client.admin.command("ping")
        return client, client[db_name]
    except (ConfigurationError, PyMongoError) as exc:
        raise DatabaseConnectionError(
            "Could not connect to MongoDB. Please verify that MongoDB is running and MONGO_URI in backend/.env is valid."
        ) from exc


def _serialize_doc(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    """Convert MongoDB ObjectId and datetime fields into JSON-safe values."""
    if doc is None:
        return None
    serialized: dict[str, Any] = {}
    for key, value in doc.items():
        if key == "_id":
            continue
        if isinstance(value, datetime):
            serialized[key] = value.isoformat()
        else:
            serialized[key] = value
    return serialized


def check_database_status() -> dict[str, str]:
    """Check whether MongoDB is configured and reachable without leaking secrets."""
    client = None
    try:
        client, _ = _get_database(ping=True)
        return {"status": "connected", "message": "MongoDB connection is healthy."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "unavailable", "message": str(exc)}
    finally:
        if client is not None:
            client.close()


def save_document_metadata(
    *,
    original_filename: str,
    saved_filename: str,
    file_type: str,
    file_size_bytes: int,
    processing_status: str = "uploaded",
) -> dict[str, Any]:
    """Insert or update uploaded document metadata in MongoDB."""
    client = None
    try:
        client, db = _get_database()
        now = _utc_now()
        payload = {
            "original_filename": original_filename,
            "saved_filename": saved_filename,
            "file_type": file_type,
            "file_size_bytes": file_size_bytes,
            "processing_status": processing_status,
            "uploaded_at": now,
            "updated_at": now,
        }
        db["documents"].update_one(
            {"saved_filename": saved_filename},
            {"$set": payload},
            upsert=True,
        )
        return _serialize_doc(payload) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save document metadata to MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def update_document_status(saved_filename: str, processing_status: str) -> bool:
    """Update a document's processing status in MongoDB."""
    client = None
    try:
        client, db = _get_database()
        result = db["documents"].update_one(
            {"saved_filename": saved_filename},
            {"$set": {"processing_status": processing_status, "updated_at": _utc_now()}},
        )
        return result.matched_count > 0
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to update document status in MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def list_document_records() -> list[dict[str, Any]]:
    """Return all document metadata records ordered by newest upload first."""
    client = None
    try:
        client, db = _get_database()
        cursor = db["documents"].find({}, {"_id": 0}).sort("uploaded_at", DESCENDING)
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to list documents from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def get_document_record(saved_filename: str) -> dict[str, Any] | None:
    """Fetch metadata for one uploaded document from MongoDB."""
    client = None
    try:
        client, db = _get_database()
        doc = db["documents"].find_one({"saved_filename": saved_filename}, {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to read document metadata from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def delete_document_record(saved_filename: str) -> bool:
    """Delete a document metadata record and its summaries from MongoDB."""
    client = None
    try:
        client, db = _get_database()
        result = db["documents"].delete_one({"saved_filename": saved_filename})
        db["summaries"].delete_many({"saved_filename": saved_filename})
        return result.deleted_count > 0
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to delete document record from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def save_summary_record(
    *,
    saved_filename: str,
    model: str,
    summary: dict[str, Any],
) -> dict[str, Any]:
    """Save a generated summary into MongoDB summary history."""
    client = None
    try:
        client, db = _get_database()
        record = {
            "summary_id": uuid4().hex,
            "saved_filename": saved_filename,
            "model": model,
            "summary": summary,
            "created_at": _utc_now(),
        }
        db["summaries"].insert_one(dict(record))
        return _serialize_doc(record) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save summary history to MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def get_summary_history(saved_filename: str) -> list[dict[str, Any]]:
    """Retrieve past summaries for a document ordered newest first."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["summaries"]
            .find({"saved_filename": saved_filename}, {"_id": 0})
            .sort("created_at", DESCENDING)
        )
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to fetch summary history from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def create_session(
    *,
    label: str | None = None,
    document_filenames: list[str] | None = None,
) -> dict[str, Any]:
    """Create a user session record in MongoDB."""
    client = None
    try:
        client, db = _get_database()
        now = _utc_now()
        session = {
            "session_id": uuid4().hex,
            "label": (label or "Personal Finance Session").strip(),
            "document_filenames": list(document_filenames or []),
            "created_at": now,
            "updated_at": now,
        }
        db["sessions"].insert_one(dict(session))
        return _serialize_doc(session) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to create session in MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def get_session(session_id: str) -> dict[str, Any] | None:
    """Fetch a user session record by session_id."""
    client = None
    try:
        client, db = _get_database()
        doc = db["sessions"].find_one({"session_id": session_id}, {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to retrieve session from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def try_sync_document_metadata(**kwargs: Any) -> dict[str, str]:
    """Best-effort metadata save that honestly reports failures instead of hiding them."""
    try:
        save_document_metadata(**kwargs)
        return {"status": "saved", "message": "Document metadata saved to MongoDB."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "connection_error", "message": str(exc)}


def try_update_document_status(saved_filename: str, processing_status: str) -> dict[str, str]:
    """Best-effort status update that honestly reports failures."""
    try:
        update_document_status(saved_filename, processing_status)
        return {"status": "updated", "message": "Document status updated in MongoDB."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "connection_error", "message": str(exc)}


def try_save_summary_record(
    *,
    saved_filename: str,
    model: str,
    summary: dict[str, Any],
) -> dict[str, str]:
    """Best-effort summary history save that honestly reports failures."""
    try:
        record = save_summary_record(saved_filename=saved_filename, model=model, summary=summary)
        return {
            "status": "saved",
            "message": "Summary saved to MongoDB history.",
            "summary_id": str(record.get("summary_id", "")),
        }
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "connection_error", "message": str(exc)}


# --- Budget Entries & Plans Persistence ---


def save_budget_entry(entry: dict[str, Any]) -> dict[str, Any]:
    """Insert a budget entry record into MongoDB."""
    client = None
    try:
        client, db = _get_database()
        now = _utc_now()
        record = {
            **entry,
            "entry_id": entry.get("entry_id") or uuid4().hex,
            "created_at": now,
            "updated_at": now,
        }
        db["budget_entries"].insert_one(dict(record))
        return _serialize_doc(record) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save budget entry to MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def list_budget_entries(profile_id: str = "default") -> list[dict[str, Any]]:
    """Return all budget entries for a profile ordered newest first."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["budget_entries"]
            .find({"profile_id": profile_id}, {"_id": 0})
            .sort("created_at", DESCENDING)
        )
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to list budget entries from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def update_budget_entry(entry_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    """Update a budget entry and return the updated record."""
    client = None
    try:
        client, db = _get_database()
        clean_updates = {k: v for k, v in updates.items() if v is not None}
        clean_updates["updated_at"] = _utc_now()
        db["budget_entries"].update_one({"entry_id": entry_id}, {"$set": clean_updates})
        doc = db["budget_entries"].find_one({"entry_id": entry_id}, {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to update budget entry in MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def delete_budget_entry(entry_id: str) -> bool:
    """Delete a budget entry by entry_id."""
    client = None
    try:
        client, db = _get_database()
        result = db["budget_entries"].delete_one({"entry_id": entry_id})
        return result.deleted_count > 0
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to delete budget entry from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def upsert_budget_plan(profile_id: str, plan_data: dict[str, Any]) -> dict[str, Any]:
    """Save or update planned monthly budget targets for a profile."""
    client = None
    try:
        client, db = _get_database()
        payload = {
            **plan_data,
            "profile_id": profile_id,
            "updated_at": _utc_now(),
        }
        db["budget_plans"].update_one(
            {"profile_id": profile_id},
            {"$set": payload, "$setOnInsert": {"created_at": _utc_now()}},
            upsert=True,
        )
        doc = db["budget_plans"].find_one({"profile_id": profile_id}, {"_id": 0})
        return _serialize_doc(doc) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save budget plan to MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def get_budget_plan(profile_id: str = "default") -> dict[str, Any] | None:
    """Fetch planned monthly budget targets for a profile."""
    client = None
    try:
        client, db = _get_database()
        doc = db["budget_plans"].find_one({"profile_id": profile_id}, {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to load budget plan from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def save_chat_message(
    *,
    saved_filename: str,
    question: str,
    answer: str,
    language_code: str,
    answer_found: bool,
    sources: list[dict[str, Any]],
) -> dict[str, Any]:
    """Persist a Q&A turn for a document in MongoDB."""
    client = None
    try:
        client, db = _get_database()
        record = {
            "message_id": uuid4().hex,
            "saved_filename": saved_filename,
            "question": question,
            "answer": answer,
            "language_code": language_code,
            "answer_found": answer_found,
            "sources": sources,
            "created_at": _utc_now(),
        }
        db["chat_messages"].insert_one(dict(record))
        return _serialize_doc(record) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save chat message to MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def list_chat_messages(saved_filename: str, limit: int = 50) -> list[dict[str, Any]]:
    """Retrieve recent Q&A messages for a document ordered oldest to newest."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["chat_messages"]
            .find({"saved_filename": saved_filename}, {"_id": 0})
            .sort("created_at", DESCENDING)
            .limit(max(1, min(limit, 200)))
        )
        items = [_serialize_doc(doc) for doc in cursor if doc]
        items.reverse()
        return items
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to fetch chat history from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()


def try_save_chat_message(**kwargs: Any) -> dict[str, str]:
    """Best-effort chat history save that never crashes Q&A responses."""
    try:
        save_chat_message(**kwargs)
        return {"status": "saved", "message": "Chat turn saved to MongoDB."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "connection_error", "message": str(exc)}


def list_recent_summaries(limit: int = 10) -> list[dict[str, Any]]:
    """Return recent document summary records across all documents."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["summaries"]
            .find({}, {"_id": 0})
            .sort("created_at", DESCENDING)
            .limit(max(1, min(limit, 50)))
        )
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to fetch recent summaries from MongoDB.") from exc
    finally:
        if client is not None:
            client.close()
