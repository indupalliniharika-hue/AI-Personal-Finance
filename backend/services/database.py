"""MongoDB integration for document metadata, summary history, and user sessions."""

import logging
import socket
import ssl
import urllib.parse
from datetime import datetime, timezone
from threading import Lock
from typing import Any
from uuid import uuid4

import certifi
import dns.resolver

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database
from pymongo.errors import (
    AutoReconnect,
    ConfigurationError,
    ConnectionFailure,
    DuplicateKeyError,
    NetworkTimeout,
    OperationFailure,
    PyMongoError,
    ServerSelectionTimeoutError,
)

from config import get_mongo_db_name, get_mongo_uri, is_placeholder

logger = logging.getLogger(__name__)


class DuplicateUserError(Exception):
    """Raised when registering an email address that already exists."""


class DatabaseConfigurationError(Exception):
    """Raised when MONGO_URI is missing or still set to a placeholder."""


class DatabaseConnectionError(Exception):
    """Raised when MongoDB cannot be reached or rejects a database operation."""

    def __init__(self, message: str, *, error_code: str = "connection_error"):
        super().__init__(message)
        self.error_code = error_code


def _uri_format_flags(uri: str) -> dict[str, Any]:
    """Return safe structural diagnostics for MONGO_URI without exposing any URI contents."""
    cleaned = (uri or "").strip()
    has_quotes = len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in {'"', "'"}
    has_env_prefix = cleaned.upper().startswith("MONGO_URI=")
    unquoted = cleaned[1:-1].strip() if has_quotes else cleaned
    if unquoted.startswith("mongodb+srv://"):
        scheme = "mongodb+srv"
    elif unquoted.startswith("mongodb://"):
        scheme = "mongodb"
    else:
        scheme = "invalid"
    return {
        "scheme": scheme,
        "has_wrapping_quotes": has_quotes,
        "has_env_prefix": has_env_prefix,
    }


_SAFE_TLS_PATTERNS = (
    "tlsv1_alert_internal_error",
    "tlsv1_alert_access_denied",
    "tlsv1_alert_protocol_version",
    "certificate_verify_failed",
    "sslv3_alert_handshake_failure",
    "handshake_failure",
    "wrong_version_number",
    "unexpected_eof",
)


def _extract_tls_detail(exc: Exception) -> str:
    """Extract an allowlisted safe OpenSSL alert token (never logs raw exception text)."""
    msg = str(exc).lower()
    for token in _SAFE_TLS_PATTERNS:
        if token in msg:
            return token
    return "unknown"


def _classify_mongo_error(exc: Exception) -> str:
    """Classify a PyMongo exception into a safe, non-secret diagnostic code."""
    msg = str(exc).lower()
    if isinstance(exc, ServerSelectionTimeoutError) or isinstance(exc, NetworkTimeout):
        if "ssl" in msg or "tls" in msg or "certificate" in msg:
            return "tls_handshake_error"
        return "timeout_or_network_blocked"
    if isinstance(exc, OperationFailure):
        return "authentication_or_permission_failed"
    if isinstance(exc, ConfigurationError):
        if "dns" in msg or "nameserver" in msg or "resolution" in msg or "srv" in msg:
            return "dns_resolution_error"
        return "uri_configuration_error"
    if isinstance(exc, ConnectionFailure):
        if "ssl" in msg or "tls" in msg or "certificate" in msg:
            return "tls_handshake_error"
        if "timed out" in msg or "timeout" in msg:
            return "timeout_or_network_blocked"
        return "connection_error"
    return "connection_error"


_mongo_lock = Lock()
_mongo_client: MongoClient | None = None
_mongo_client_uri: str | None = None
_indexes_ensured = False


def _utc_now() -> datetime:
    """Return current UTC timestamp."""
    return datetime.now(timezone.utc)


def close_mongo_client() -> None:
    """Safely close the shared pooled MongoClient (called on FastAPI shutdown)."""
    global _mongo_client, _mongo_client_uri, _indexes_ensured
    with _mongo_lock:
        if _mongo_client is not None:
            try:
                _mongo_client.close()
            except Exception:
                pass
        _mongo_client = None
        _mongo_client_uri = None
        _indexes_ensured = False


def _get_database(*, ping: bool = False) -> tuple[MongoClient, Database]:
    """Return the shared pooled MongoClient targeting the configured database.

    Do NOT call client.close() per request; call close_mongo_client() on shutdown.
    Set ping=True for explicit health checks. Never includes URI/credentials in errors.
    """
    global _mongo_client, _mongo_client_uri, _indexes_ensured
    uri = get_mongo_uri()
    if is_placeholder(uri):
        raise DatabaseConfigurationError(
            "MongoDB is not configured. Add your real MONGO_URI to backend/.env."
        )

    db_name = get_mongo_db_name()
    try:
        with _mongo_lock:
            if _mongo_client is None or _mongo_client_uri != uri:
                if _mongo_client is not None:
                    try:
                        _mongo_client.close()
                    except Exception:
                        pass
                client: MongoClient = MongoClient(
                    uri,
                    maxPoolSize=20,
                    minPoolSize=1,
                    maxIdleTimeMS=45000,
                    serverSelectionTimeoutMS=15000,
                    connectTimeoutMS=10000,
                    socketTimeoutMS=15000,
                    retryWrites=True,
                    retryReads=True,
                )
                _mongo_client = client
                _mongo_client_uri = uri
                _indexes_ensured = False
            else:
                client = _mongo_client

        if ping:
            client.admin.command("ping")
        return client, client[db_name]
    except (ConfigurationError, PyMongoError) as exc:
        error_code = _classify_mongo_error(exc)
        flags = _uri_format_flags(uri)
        tls_detail = _extract_tls_detail(exc) if error_code == "tls_handshake_error" else "n/a"
        # Safe log: NEVER logs raw URI, credentials, hostnames, or exception message text
        logger.warning(
            "MongoDB connection failed: error_type=%s error_code=%s tls_detail=%s scheme=%s "
            "has_wrapping_quotes=%s has_env_prefix=%s db_name=%s",
            type(exc).__name__,
            error_code,
            tls_detail,
            flags["scheme"],
            flags["has_wrapping_quotes"],
            flags["has_env_prefix"],
            db_name,
        )
        raise DatabaseConnectionError(
            "Could not connect to MongoDB. Please verify that MongoDB is running and MONGO_URI in backend/.env is valid.",
            error_code=error_code,
        ) from exc


def ensure_indexes(*, force: bool = False) -> dict[str, str]:
    """Create all required MongoDB indexes once during startup.

    Safe to call repeatedly; returns status dict without leaking credentials.
    """
    global _indexes_ensured
    with _mongo_lock:
        if _indexes_ensured and not force:
            return {"status": "already_ensured"}

    try:
        _, db = _get_database()
        db["users"].create_index(
            [("email_normalized", ASCENDING)], unique=True, name="uniq_email_normalized"
        )
        db["users"].create_index(
            [("user_id", ASCENDING)], unique=True, name="uniq_user_id"
        )
        db["documents"].create_index(
            [("user_id", ASCENDING), ("saved_filename", ASCENDING)],
            name="idx_docs_user_file",
        )
        db["documents"].create_index(
            [("user_id", ASCENDING), ("uploaded_at", DESCENDING)],
            name="idx_docs_user_uploaded",
        )
        db["summaries"].create_index(
            [("user_id", ASCENDING), ("saved_filename", ASCENDING), ("created_at", DESCENDING)],
            name="idx_summaries_user_file_created",
        )
        db["summaries"].create_index(
            [("user_id", ASCENDING), ("created_at", DESCENDING)],
            name="idx_summaries_user_created",
        )
        db["sessions"].create_index(
            [("user_id", ASCENDING), ("session_id", ASCENDING)],
            name="idx_sessions_user_id",
        )
        db["budget_entries"].create_index(
            [("user_id", ASCENDING), ("profile_id", ASCENDING), ("created_at", DESCENDING)],
            name="idx_budget_entries_user_profile",
        )
        db["budget_entries"].create_index(
            [("user_id", ASCENDING), ("entry_id", ASCENDING)],
            name="idx_budget_entries_user_entry",
        )
        db["budget_plans"].create_index(
            [("user_id", ASCENDING), ("profile_id", ASCENDING)],
            name="idx_budget_plans_user_profile",
        )
        db["chat_messages"].create_index(
            [("user_id", ASCENDING), ("saved_filename", ASCENDING), ("created_at", DESCENDING)],
            name="idx_chat_user_file_created",
        )
        with _mongo_lock:
            _indexes_ensured = True
        return {"status": "ok"}
    except DatabaseConfigurationError as exc:
        logger.warning("Skipping MongoDB index creation: %s", exc)
        return {"status": "not_configured"}
    except (DatabaseConnectionError, PyMongoError) as exc:
        logger.warning("Skipping MongoDB index creation: %s", type(exc).__name__)
        return {"status": "unavailable"}


def _safe_ssl_reason(exc: BaseException) -> str:
    """Return an allowlisted safe OpenSSL reason string (never raw exception text)."""
    reason = str(getattr(exc, "reason", "") or "").lower()
    for token in _SAFE_TLS_PATTERNS:
        if token in reason:
            return token
    if reason and reason.replace("_", "").isalnum() and len(reason) <= 48:
        return reason
    return _extract_tls_detail(exc)


def _probe_node_tls(
    host: str,
    port: int,
    *,
    cafile: str | None,
    tls12_only: bool = False,
    timeout: float = 5.0,
) -> dict[str, Any]:
    """Perform a single verified TCP + TLS handshake probe (never disables verification)."""
    ctx = ssl.create_default_context(cafile=cafile)
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    if tls12_only:
        ctx.maximum_version = ssl.TLSVersion.TLSv1_2

    try:
        sock = socket.create_connection((host, port), timeout=timeout)
    except socket.timeout:
        return {"stage": "tcp", "ok": False, "detail": "tcp_timeout"}
    except OSError:
        return {"stage": "tcp", "ok": False, "detail": "tcp_connect_failed"}

    with sock:
        try:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                cipher = ssock.cipher()
                return {
                    "stage": "tls",
                    "ok": True,
                    "tls_version": ssock.version() or "unknown",
                    "cipher": cipher[0] if cipher else "unknown",
                }
        except ssl.SSLError as exc:
            return {
                "stage": "tls",
                "ok": False,
                "detail": _safe_ssl_reason(exc),
                "verify_code": getattr(exc, "verify_code", None),
            }
        except OSError:
            return {"stage": "tls", "ok": False, "detail": "tls_socket_error"}


def run_atlas_tls_diagnostic() -> dict[str, Any]:
    """Temporary startup diagnostic testing DNS SRV + per-node verified TLS handshakes.

    Strictly secret-free: NEVER logs or returns hostnames, IPs, URIs, credentials, or raw errors.
    NEVER disables TLS certificate verification.
    """
    import pymongo

    uri = get_mongo_uri()
    flags = _uri_format_flags(uri)
    result: dict[str, Any] = {
        "runtime": {
            "openssl": ssl.OPENSSL_VERSION,
            "pymongo": pymongo.__version__,
            "certifi": certifi.__version__,
            "certifi_exists": bool(certifi.where()),
        },
        "uri": flags,
        "srv": {"status": "skipped", "record_count": 0, "ports": []},
        "nodes": [],
        "pymongo_ping": {},
    }

    if is_placeholder(uri) or flags["has_wrapping_quotes"] or flags["has_env_prefix"]:
        logger.warning("ATLAS_DIAG uri_flags=%s runtime=%s", flags, result["runtime"])
        return result

    parsed = urllib.parse.urlsplit(uri.strip())
    result["uri"]["query_keys"] = sorted(urllib.parse.parse_qs(parsed.query).keys())
    srv_host = parsed.hostname

    if flags["scheme"] == "mongodb+srv" and srv_host:
        try:
            answers = dns.resolver.resolve(f"_mongodb._tcp.{srv_host}", "SRV")
            targets = [(str(r.target).rstrip("."), int(r.port)) for r in answers]
            result["srv"] = {
                "status": "ok",
                "record_count": len(targets),
                "ports": sorted({p for _, p in targets}),
            }
        except Exception as exc:
            result["srv"] = {"status": "error", "error_type": type(exc).__name__, "record_count": 0, "ports": []}
            targets = []

        # Also check TXT record option key names only (never values)
        try:
            txt_answers = dns.resolver.resolve(srv_host, "TXT")
            txt_keys: set[str] = set()
            for r in txt_answers:
                for raw in getattr(r, "strings", []):
                    part = raw.decode("utf-8", errors="ignore")
                    for kv in part.split("&"):
                        if "=" in kv:
                            txt_keys.add(kv.split("=", 1)[0].strip().lower())
            result["srv"]["txt_keys"] = sorted(txt_keys)
        except Exception:
            result["srv"]["txt_keys"] = []

        # Probe each Atlas node anonymously as node=0, 1, 2...
        for idx, (host, port) in enumerate(targets[:5]):
            node_report = {
                "node": idx,
                "port": port,
                "default_ca": _probe_node_tls(host, port, cafile=None, tls12_only=False),
                "certifi_ca": _probe_node_tls(host, port, cafile=certifi.where(), tls12_only=False),
                "certifi_tls12": _probe_node_tls(host, port, cafile=certifi.where(), tls12_only=True),
            }
            result["nodes"].append(node_report)

    # Compare PyMongo ping using default CA vs certifi CA (both strictly verified)
    for label, extra in (("default_ca", {}), ("certifi_ca", {"tlsCAFile": certifi.where()})):
        tmp_client = None
        try:
            tmp_client = MongoClient(
                uri,
                serverSelectionTimeoutMS=5000,
                connectTimeoutMS=5000,
                socketTimeoutMS=5000,
                **extra,
            )
            tmp_client.admin.command("ping")
            result["pymongo_ping"][label] = {"ok": True}
        except Exception as exc:
            code = _classify_mongo_error(exc)
            result["pymongo_ping"][label] = {
                "ok": False,
                "error_type": type(exc).__name__,
                "error_code": code,
                "tls_detail": _extract_tls_detail(exc) if code == "tls_handshake_error" else "n/a",
            }
        finally:
            if tmp_client is not None:
                try:
                    tmp_client.close()
                except Exception:
                    pass

    logger.warning(
        "ATLAS_DIAG runtime=%s uri=%s srv=%s nodes=%s pymongo_ping=%s",
        result["runtime"],
        result["uri"],
        result["srv"],
        result["nodes"],
        result["pymongo_ping"],
    )
    return result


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
    try:
        _get_database(ping=True)
        return {"status": "connected", "message": "MongoDB connection is healthy."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {
            "status": "unavailable",
            "error_code": exc.error_code,
            "message": str(exc),
        }


def _user_scope(saved_filename_or_query: dict[str, Any], user_id: str | None) -> dict[str, Any]:
    """Enforce strict user_id scoping on MongoDB queries when user_id is provided."""
    query = dict(saved_filename_or_query)
    if user_id is not None:
        query["user_id"] = user_id
    return query


def _log_user_op_error(operation: str, exc: BaseException, *, retrying: bool = False) -> str:
    """Safely log a MongoDB user operation error without exposing PII, tokens, or URIs."""
    error_code = _classify_mongo_error(exc)
    tls_detail = _extract_tls_detail(exc) if error_code == "tls_handshake_error" else "n/a"
    if retrying:
        logger.warning(
            "Transient MongoDB error during %s; retrying once: error_type=%s error_code=%s tls_detail=%s",
            operation,
            type(exc).__name__,
            error_code,
            tls_detail,
        )
    else:
        logger.warning(
            "MongoDB %s failed: error_type=%s error_code=%s tls_detail=%s db_name=%s",
            operation,
            type(exc).__name__,
            error_code,
            tls_detail,
            get_mongo_db_name(),
        )
    return error_code


def _find_user_with_retry(operation: str, query: dict[str, Any]) -> dict[str, Any] | None:
    """Execute a read-only user lookup with one safe retry on transient connection errors."""
    for attempt in range(2):
        try:
            _, db = _get_database()
            return db["users"].find_one(query, {"_id": 0})
        except ServerSelectionTimeoutError:
            # Subclass of AutoReconnect; do not double a full 15s server selection timeout
            raise
        except (AutoReconnect, NetworkTimeout) as exc:
            if attempt == 0:
                _log_user_op_error(operation, exc, retrying=True)
                continue
            raise
    return None


def create_user(
    *,
    full_name: str,
    email: str,
    password_hash: str,
) -> dict[str, Any]:
    """Insert a new user record with a unique index on normalized email."""
    normalized = email.strip().lower()
    try:
        _, db = _get_database()
        if not _indexes_ensured:
            ensure_indexes()
        users = db["users"]
        now = _utc_now()
        record = {
            "user_id": uuid4().hex,
            "full_name": full_name.strip(),
            "email": normalized,
            "email_normalized": normalized,
            "password_hash": password_hash,
            "is_active": True,
            "created_at": now,
            "updated_at": now,
        }
        users.insert_one(dict(record))
        return _serialize_doc(record) or {}
    except DuplicateKeyError as exc:
        raise DuplicateUserError("An account with this email already exists.") from exc
    except PyMongoError as exc:
        error_code = _log_user_op_error("create_user", exc)
        raise DatabaseConnectionError(
            "Failed to create user account in MongoDB.",
            error_code=error_code,
        ) from exc


def get_user_by_email(email: str) -> dict[str, Any] | None:
    """Fetch a user record (including password_hash for server-side verification) by email."""
    normalized = (email or "").strip().lower()
    try:
        doc = _find_user_with_retry("get_user_by_email", {"email_normalized": normalized})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        error_code = _log_user_op_error("get_user_by_email", exc)
        raise DatabaseConnectionError(
            "Failed to look up user account in MongoDB.",
            error_code=error_code,
        ) from exc


def get_user_by_id(user_id: str) -> dict[str, Any] | None:
    """Fetch a user record by user_id."""
    try:
        doc = _find_user_with_retry("get_user_by_id", {"user_id": user_id})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        error_code = _log_user_op_error("get_user_by_id", exc)
        raise DatabaseConnectionError(
            "Failed to read user account from MongoDB.",
            error_code=error_code,
        ) from exc


def save_document_metadata(
    *,
    original_filename: str,
    saved_filename: str,
    file_type: str,
    file_size_bytes: int,
    processing_status: str = "uploaded",
    user_id: str | None = None,
) -> dict[str, Any]:
    """Insert or update uploaded document metadata in MongoDB scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        now = _utc_now()
        payload: dict[str, Any] = {
            "original_filename": original_filename,
            "saved_filename": saved_filename,
            "file_type": file_type,
            "file_size_bytes": file_size_bytes,
            "processing_status": processing_status,
            "uploaded_at": now,
            "updated_at": now,
        }
        if user_id is not None:
            payload["user_id"] = user_id
        db["documents"].update_one(
            _user_scope({"saved_filename": saved_filename}, user_id),
            {"$set": payload},
            upsert=True,
        )
        return _serialize_doc(payload) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save document metadata to MongoDB.") from exc


def update_document_status(saved_filename: str, processing_status: str, user_id: str | None = None) -> bool:
    """Update a document's processing status in MongoDB scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        result = db["documents"].update_one(
            _user_scope({"saved_filename": saved_filename}, user_id),
            {"$set": {"processing_status": processing_status, "updated_at": _utc_now()}},
        )
        return result.matched_count > 0
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to update document status in MongoDB.") from exc


def list_document_records(user_id: str | None = None) -> list[dict[str, Any]]:
    """Return document metadata records ordered by newest upload first (strictly user-scoped)."""
    client = None
    try:
        client, db = _get_database()
        cursor = db["documents"].find(_user_scope({}, user_id), {"_id": 0}).sort("uploaded_at", DESCENDING)
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to list documents from MongoDB.") from exc


def get_document_record(saved_filename: str, user_id: str | None = None) -> dict[str, Any] | None:
    """Fetch metadata for one uploaded document scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        doc = db["documents"].find_one(_user_scope({"saved_filename": saved_filename}, user_id), {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to read document metadata from MongoDB.") from exc


def delete_document_record(saved_filename: str, user_id: str | None = None) -> bool:
    """Delete a document metadata record, its summaries, and its chat history scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        doc_filter = _user_scope({"saved_filename": saved_filename}, user_id)
        result = db["documents"].delete_one(doc_filter)
        db["summaries"].delete_many(doc_filter)
        db["chat_messages"].delete_many(doc_filter)
        return result.deleted_count > 0
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to delete document record from MongoDB.") from exc


def save_summary_record(
    *,
    saved_filename: str,
    model: str,
    summary: dict[str, Any],
    user_id: str | None = None,
) -> dict[str, Any]:
    """Save a generated summary into MongoDB summary history scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        record: dict[str, Any] = {
            "summary_id": uuid4().hex,
            "saved_filename": saved_filename,
            "model": model,
            "summary": summary,
            "created_at": _utc_now(),
        }
        if user_id is not None:
            record["user_id"] = user_id
        db["summaries"].insert_one(dict(record))
        return _serialize_doc(record) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save summary history to MongoDB.") from exc


def get_summary_history(saved_filename: str, user_id: str | None = None) -> list[dict[str, Any]]:
    """Retrieve past summaries for a document ordered newest first scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["summaries"]
            .find(_user_scope({"saved_filename": saved_filename}, user_id), {"_id": 0})
            .sort("created_at", DESCENDING)
        )
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to fetch summary history from MongoDB.") from exc


def create_session(
    *,
    label: str | None = None,
    document_filenames: list[str] | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """Create a user session record in MongoDB scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        now = _utc_now()
        session: dict[str, Any] = {
            "session_id": uuid4().hex,
            "label": (label or "Personal Finance Session").strip(),
            "document_filenames": list(document_filenames or []),
            "created_at": now,
            "updated_at": now,
        }
        if user_id is not None:
            session["user_id"] = user_id
        db["sessions"].insert_one(dict(session))
        return _serialize_doc(session) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to create session in MongoDB.") from exc


def get_session(session_id: str, user_id: str | None = None) -> dict[str, Any] | None:
    """Fetch a user session record by session_id scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        doc = db["sessions"].find_one(_user_scope({"session_id": session_id}, user_id), {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to retrieve session from MongoDB.") from exc


def try_sync_document_metadata(**kwargs: Any) -> dict[str, str]:
    """Best-effort metadata save that honestly reports failures instead of hiding them."""
    try:
        save_document_metadata(**kwargs)
        return {"status": "saved", "message": "Document metadata saved to MongoDB."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "connection_error", "message": str(exc)}


def try_update_document_status(
    saved_filename: str,
    processing_status: str,
    user_id: str | None = None,
) -> dict[str, str]:
    """Best-effort status update that honestly reports failures."""
    try:
        update_document_status(saved_filename, processing_status, user_id=user_id)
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
    user_id: str | None = None,
) -> dict[str, str]:
    """Best-effort summary history save that honestly reports failures."""
    try:
        record = save_summary_record(
            saved_filename=saved_filename,
            model=model,
            summary=summary,
            user_id=user_id,
        )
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


def list_budget_entries(profile_id: str = "default", user_id: str | None = None) -> list[dict[str, Any]]:
    """Return all budget entries for a profile strictly scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["budget_entries"]
            .find(_user_scope({"profile_id": profile_id}, user_id), {"_id": 0})
            .sort("created_at", DESCENDING)
        )
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to list budget entries from MongoDB.") from exc


def update_budget_entry(entry_id: str, updates: dict[str, Any], user_id: str | None = None) -> dict[str, Any] | None:
    """Update a budget entry scoped by user_id and return the updated record."""
    client = None
    try:
        client, db = _get_database()
        filt = _user_scope({"entry_id": entry_id}, user_id)
        clean_updates = {k: v for k, v in updates.items() if v is not None and k != "user_id"}
        clean_updates["updated_at"] = _utc_now()
        result = db["budget_entries"].update_one(filt, {"$set": clean_updates})
        if result.matched_count == 0:
            return None
        doc = db["budget_entries"].find_one(filt, {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to update budget entry in MongoDB.") from exc


def delete_budget_entry(entry_id: str, user_id: str | None = None) -> bool:
    """Delete a budget entry scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        result = db["budget_entries"].delete_one(_user_scope({"entry_id": entry_id}, user_id))
        return result.deleted_count > 0
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to delete budget entry from MongoDB.") from exc


def upsert_budget_plan(profile_id: str, plan_data: dict[str, Any], user_id: str | None = None) -> dict[str, Any]:
    """Save or update planned monthly budget targets scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        filt = _user_scope({"profile_id": profile_id}, user_id)
        payload: dict[str, Any] = {
            **plan_data,
            "profile_id": profile_id,
            "updated_at": _utc_now(),
        }
        if user_id is not None:
            payload["user_id"] = user_id
        db["budget_plans"].update_one(
            filt,
            {"$set": payload, "$setOnInsert": {"created_at": _utc_now()}},
            upsert=True,
        )
        doc = db["budget_plans"].find_one(filt, {"_id": 0})
        return _serialize_doc(doc) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save budget plan to MongoDB.") from exc


def get_budget_plan(profile_id: str = "default", user_id: str | None = None) -> dict[str, Any] | None:
    """Fetch planned monthly budget targets strictly scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        doc = db["budget_plans"].find_one(_user_scope({"profile_id": profile_id}, user_id), {"_id": 0})
        return _serialize_doc(doc)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to load budget plan from MongoDB.") from exc


def save_chat_message(
    *,
    saved_filename: str,
    question: str,
    answer: str,
    language_code: str,
    answer_found: bool,
    sources: list[dict[str, Any]],
    user_id: str | None = None,
) -> dict[str, Any]:
    """Persist a Q&A turn for a document in MongoDB scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        record: dict[str, Any] = {
            "message_id": uuid4().hex,
            "saved_filename": saved_filename,
            "question": question,
            "answer": answer,
            "language_code": language_code,
            "answer_found": answer_found,
            "sources": sources,
            "created_at": _utc_now(),
        }
        if user_id is not None:
            record["user_id"] = user_id
        db["chat_messages"].insert_one(dict(record))
        return _serialize_doc(record) or {}
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to save chat message to MongoDB.") from exc


def list_chat_messages(saved_filename: str, limit: int = 50, user_id: str | None = None) -> list[dict[str, Any]]:
    """Retrieve recent Q&A messages for a document ordered oldest to newest scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["chat_messages"]
            .find(_user_scope({"saved_filename": saved_filename}, user_id), {"_id": 0})
            .sort("created_at", DESCENDING)
            .limit(max(1, min(limit, 200)))
        )
        items = [_serialize_doc(doc) for doc in cursor if doc]
        items.reverse()
        return items
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to fetch chat history from MongoDB.") from exc


def try_save_chat_message(**kwargs: Any) -> dict[str, str]:
    """Best-effort chat history save that never crashes Q&A responses."""
    try:
        save_chat_message(**kwargs)
        return {"status": "saved", "message": "Chat turn saved to MongoDB."}
    except DatabaseConfigurationError as exc:
        return {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return {"status": "connection_error", "message": str(exc)}


def clear_chat_messages(saved_filename: str, user_id: str | None = None) -> int:
    """Delete persisted Q&A chat messages for a single document scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        result = db["chat_messages"].delete_many(_user_scope({"saved_filename": saved_filename}, user_id))
        return int(result.deleted_count)
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to clear chat history from MongoDB.") from exc


def list_recent_summaries(limit: int = 10, user_id: str | None = None) -> list[dict[str, Any]]:
    """Return recent document summary records scoped by user_id."""
    client = None
    try:
        client, db = _get_database()
        cursor = (
            db["summaries"]
            .find(_user_scope({}, user_id), {"_id": 0})
            .sort("created_at", DESCENDING)
            .limit(max(1, min(limit, 50)))
        )
        return [_serialize_doc(doc) for doc in cursor if doc]
    except PyMongoError as exc:
        raise DatabaseConnectionError("Failed to fetch recent summaries from MongoDB.") from exc
