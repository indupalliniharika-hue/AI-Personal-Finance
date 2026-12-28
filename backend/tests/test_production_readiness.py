"""Tests for production-readiness fixes: CORS, cookie deletion, MongoDB pooling, indexes, and frontend prod config."""

import json
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi import Response

import config
from routers import language as language_router
from services import auth_service, database

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIR = PROJECT_ROOT / "frontend"


def test_allowed_origins_env_parsing(monkeypatch):
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    defaults = config.get_allowed_origins()
    assert "http://localhost:5173" in defaults

    monkeypatch.setenv("ALLOWED_ORIGINS", "https://app.example.com/, https://staging.example.com, *")
    parsed = config.get_allowed_origins()
    assert parsed == ["https://app.example.com", "https://staging.example.com"]
    assert "*" not in parsed

    # Wildcard-only value falls back safely because credentials require explicit origins
    monkeypatch.setenv("ALLOWED_ORIGINS", "*")
    assert config.get_allowed_origins() == list(config.DEFAULT_ALLOWED_ORIGINS)


def test_clear_auth_cookies_uses_matching_security_attributes(monkeypatch):
    monkeypatch.setenv("COOKIE_SECURE", "true")
    monkeypatch.setenv("COOKIE_SAMESITE", "none")

    resp = Response()
    auth_service.clear_auth_cookies(resp)
    headers = resp.headers.getlist("set-cookie")
    assert len(headers) == 2

    access_hdr = next(h for h in headers if h.startswith(f"{auth_service.ACCESS_COOKIE_NAME}="))
    csrf_hdr = next(h for h in headers if h.startswith(f"{auth_service.CSRF_COOKIE_NAME}="))

    assert "Secure" in access_hdr
    assert "HttpOnly" in access_hdr
    assert "SameSite=none" in access_hdr
    assert "Max-Age=0" in access_hdr

    assert "Secure" in csrf_hdr
    assert "SameSite=none" in csrf_hdr
    assert "Max-Age=0" in csrf_hdr
    assert "HttpOnly" not in csrf_hdr


def test_mongodb_singleton_pool_and_shutdown_cleanup(monkeypatch):
    database.close_mongo_client()
    fake_uri = "mongodb://test_user:test_pass@127.0.0.1:27017/testdb"
    monkeypatch.setenv("MONGO_URI", fake_uri)
    monkeypatch.setenv("MONGO_DB_NAME", "testdb")

    mock_client = MagicMock()
    mock_client.__getitem__.return_value = MagicMock()

    with patch.object(database, "MongoClient", return_value=mock_client) as mock_ctor:
        c1, _ = database._get_database()
        c2, _ = database._get_database()
        assert c1 is c2
        assert mock_ctor.call_count == 1
        _, kwargs = mock_ctor.call_args
        assert kwargs["maxPoolSize"] == 20
        assert kwargs["minPoolSize"] == 1
        assert kwargs["serverSelectionTimeoutMS"] == 15000
        assert kwargs["connectTimeoutMS"] == 10000
        assert kwargs["socketTimeoutMS"] == 15000
        assert kwargs["retryWrites"] is True
        assert kwargs["retryReads"] is True

        # Per-request helpers must NOT close the shared pooled client
        database.get_user_by_id("nonexistent")
        mock_client.close.assert_not_called()

        # Shutdown closes the shared client exactly once
        database.close_mongo_client()
        mock_client.close.assert_called_once()


def test_mongodb_ensure_indexes_runs_once_and_handles_unconfigured(monkeypatch):
    database.close_mongo_client()
    monkeypatch.setenv("MONGO_URI", "your_mongodb_uri_here")
    assert database.ensure_indexes()["status"] == "not_configured"

    monkeypatch.setenv("MONGO_URI", "mongodb://test_user:test_pass@127.0.0.1:27017/testdb")
    mock_collections = {}

    def get_collection(name):
        if name not in mock_collections:
            mock_collections[name] = MagicMock()
        return mock_collections[name]

    mock_db = MagicMock()
    mock_db.__getitem__.side_effect = get_collection
    mock_client = MagicMock()
    mock_client.__getitem__.return_value = mock_db

    try:
        with patch.object(database, "MongoClient", return_value=mock_client):
            res1 = database.ensure_indexes()
            assert res1["status"] == "ok"
            for expected_coll in (
                "users",
                "documents",
                "summaries",
                "sessions",
                "budget_entries",
                "budget_plans",
                "chat_messages",
            ):
                assert expected_coll in mock_collections
                assert mock_collections[expected_coll].create_index.called

            # Second call is a no-op
            calls_before = mock_collections["users"].create_index.call_count
            res2 = database.ensure_indexes()
            assert res2["status"] == "already_ensured"
            assert mock_collections["users"].create_index.call_count == calls_before
    finally:
        database.close_mongo_client()


def test_storage_dir_env_override_and_unused_helper_removed(monkeypatch, tmp_path):
    custom = tmp_path / "persistent_uploads"
    monkeypatch.setenv("UPLOAD_DIR", str(custom))
    assert config._resolve_storage_dir("UPLOAD_DIR", tmp_path / "fallback") == custom.resolve()

    assert not hasattr(language_router, "_extract_pages_or_http_error")


def test_frontend_production_api_and_vercel_config():
    client_js = (FRONTEND_DIR / "src" / "api" / "client.js").read_text(encoding="utf-8")
    assert "http://127.0.0.1:8000" not in client_js
    assert '"/api"' in client_js

    dashboard_jsx = (FRONTEND_DIR / "src" / "pages" / "DashboardPage.jsx").read_text(encoding="utf-8")
    assert "uvicorn main:app" not in dashboard_jsx

    vercel_cfg = json.loads((FRONTEND_DIR / "vercel.json").read_text(encoding="utf-8"))
    rewrites = vercel_cfg.get("rewrites", [])
    assert any(r.get("source") == "/api/:path*" for r in rewrites)
    assert any(r.get("destination") == "/index.html" for r in rewrites)


def test_jwt_and_mongo_safe_diagnostics_never_leak_secrets(monkeypatch, caplog):
    # 1. Missing JWT_SECRET_KEY
    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
    st = config.get_jwt_config_status()
    assert st == {
        "present": False,
        "length_ok": False,
        "is_placeholder": False,
        "has_wrapping_quotes": False,
        "configured": False,
    }

    # 2. Too-short JWT_SECRET_KEY
    monkeypatch.setenv("JWT_SECRET_KEY", "short_secret_value")
    st_short = config.get_jwt_config_status()
    assert st_short["present"] is True
    assert st_short["length_ok"] is False
    assert st_short["configured"] is False
    assert "short_secret_value" not in str(st_short)

    # 3. Valid secret with accidental wrapping quotes still flagged accurately
    monkeypatch.setenv("JWT_SECRET_KEY", '"' + ("a" * 40) + '"')
    st_quotes = config.get_jwt_config_status()
    assert st_quotes["has_wrapping_quotes"] is True
    assert st_quotes["configured"] is True

    # 4. Placeholder token rejected
    monkeypatch.setenv("JWT_SECRET_KEY", "your-secret-placeholder-12345678901234567890")
    assert config.get_jwt_config_status()["is_placeholder"] is True
    assert config.get_jwt_config_status()["configured"] is False

    # 5. MongoDB error classification & safe logging (no URI/credentials leaked)
    from pymongo.errors import ConfigurationError, OperationFailure, ServerSelectionTimeoutError

    assert database._classify_mongo_error(ServerSelectionTimeoutError("timed out")) == "timeout_or_network_blocked"
    assert database._classify_mongo_error(OperationFailure("bad auth")) == "authentication_or_permission_failed"
    assert database._classify_mongo_error(ConfigurationError("DNS query failed for srv")) == "dns_resolution_error"
    assert database._classify_mongo_error(ConfigurationError("Invalid URI")) == "uri_configuration_error"
    assert (
        database._extract_tls_detail(
            ServerSelectionTimeoutError("SSL handshake failed: [SSL: TLSV1_ALERT_INTERNAL_ERROR] secret")
        )
        == "tlsv1_alert_internal_error"
    )
    assert (
        database._extract_tls_detail(ServerSelectionTimeoutError("SSL: CERTIFICATE_VERIFY_FAILED"))
        == "certificate_verify_failed"
    )
    assert database._extract_tls_detail(ServerSelectionTimeoutError("other secret error")) == "unknown"

    database.close_mongo_client()
    secret_uri = "mongodb+srv://super_secret_user:super_secret_pass@cluster0.example.mongodb.net/mydb"
    monkeypatch.setenv("MONGO_URI", secret_uri)
    with patch.object(
        database,
        "MongoClient",
        side_effect=ServerSelectionTimeoutError(f"failed {secret_uri}"),
    ):
        with caplog.at_level("WARNING"):
            res = database.check_database_status()
    assert res["status"] == "unavailable"
    assert res["error_code"] == "timeout_or_network_blocked"
    assert "super_secret_user" not in str(res)
    assert "super_secret_pass" not in str(res)
    assert "super_secret_user" not in caplog.text
    assert "super_secret_pass" not in caplog.text
    assert "scheme=mongodb+srv" in caplog.text
    database.close_mongo_client()


def test_atlas_tls_diagnostic_never_leaks_hosts_ips_or_secrets(monkeypatch, caplog):
    from pymongo.errors import ServerSelectionTimeoutError

    secret_host = "secret-cluster-0.hidden.mongodb.net"
    secret_node = "ac-abc123-shard-00-00.hidden.mongodb.net"
    secret_uri = f"mongodb+srv://db_admin:db_secret_pw@{secret_host}/finance"
    monkeypatch.setenv("MONGO_URI", secret_uri)

    fake_srv = MagicMock()
    fake_srv.target = f"{secret_node}."
    fake_srv.port = 27017

    fake_txt = MagicMock()
    fake_txt.strings = [b"authSource=admin&replicaSet=atlas-xyz-shard-0"]

    def fake_resolve(_qname, rdtype):
        return [fake_srv] if rdtype == "SRV" else [fake_txt]

    with patch.object(database.dns.resolver, "resolve", side_effect=fake_resolve), \
         patch.object(
             database,
             "_probe_node_tls",
             return_value={
                 "stage": "tls",
                 "ok": False,
                 "detail": "tlsv1_alert_internal_error",
                 "verify_code": None,
             },
         ), \
         patch.object(
             database,
             "MongoClient",
             side_effect=ServerSelectionTimeoutError(
                 f"SSL handshake failed: {secret_node}:27017 [SSL: TLSV1_ALERT_INTERNAL_ERROR]"
             ),
         ):
        with caplog.at_level("WARNING"):
            report = database.run_atlas_tls_diagnostic()

    assert report["srv"]["status"] == "ok"
    assert report["srv"]["record_count"] == 1
    assert report["srv"]["ports"] == [27017]
    assert report["srv"]["txt_keys"] == ["authsource", "replicaset"]
    assert len(report["nodes"]) == 1
    assert report["nodes"][0]["default_ca"]["detail"] == "tlsv1_alert_internal_error"
    assert report["pymongo_ping"]["certifi_ca"]["tls_detail"] == "tlsv1_alert_internal_error"

    combined = f"{report}\n{caplog.text}"
    for forbidden in (secret_host, secret_node, "db_admin", "db_secret_pw", "atlas-xyz-shard-0", "mongodb+srv://"):
        assert forbidden not in combined


def test_user_lookup_transient_retry_recovery_and_safe_logging(caplog):
    from pymongo.errors import AutoReconnect, NetworkTimeout, ServerSelectionTimeoutError

    private_email = "private.student@example.com"
    private_uid = "user_secret_id_98765"
    private_hash = "$argon2id$secret_hash_value"
    fake_user = {"user_id": private_uid, "email": private_email, "full_name": "Student"}

    # 1. get_user_by_email recovers after one transient AutoReconnect
    users_coll = MagicMock()
    users_coll.find_one.side_effect = [
        AutoReconnect(f"dropped connection for {private_email}"),
        fake_user,
    ]
    fake_db = {"users": users_coll}
    with patch.object(database, "_get_database", return_value=(None, fake_db)), \
         caplog.at_level("WARNING"):
        found = database.get_user_by_email(private_email)
    assert found == fake_user
    assert users_coll.find_one.call_count == 2
    assert "retrying once" in caplog.text
    assert private_email not in caplog.text

    # 2. get_user_by_id recovers after one transient NetworkTimeout
    caplog.clear()
    users_coll.find_one.reset_mock()
    users_coll.find_one.side_effect = [
        NetworkTimeout(f"timeout reading {private_uid}"),
        fake_user,
    ]
    with patch.object(database, "_get_database", return_value=(None, fake_db)), \
         caplog.at_level("WARNING"):
        found_by_id = database.get_user_by_id(private_uid)
    assert found_by_id == fake_user
    assert users_coll.find_one.call_count == 2
    assert "retrying once" in caplog.text
    assert private_uid not in caplog.text

    # 3. Exhausted transient retries raise DatabaseConnectionError with safe error_code and no PII
    caplog.clear()
    users_coll.find_one.reset_mock()
    users_coll.find_one.side_effect = [
        AutoReconnect(f"fail1 {private_email}"),
        AutoReconnect(f"fail2 {private_email} mongodb+srv://u:p@host"),
    ]
    with patch.object(database, "_get_database", return_value=(None, fake_db)), \
         caplog.at_level("WARNING"):
        with pytest.raises(database.DatabaseConnectionError) as exc_info:
            database.get_user_by_email(private_email)
    assert exc_info.value.error_code == "connection_error"
    assert "Failed to look up user account in MongoDB." in str(exc_info.value)
    assert users_coll.find_one.call_count == 2
    assert "MongoDB get_user_by_email failed:" in caplog.text
    assert "error_type=AutoReconnect" in caplog.text
    for forbidden in (private_email, "mongodb+srv://", "u:p@host", "fail2"):
        assert forbidden not in caplog.text

    # 4. Non-retryable ServerSelectionTimeoutError fails immediately (no retry) and logs safe tls_detail
    caplog.clear()
    users_coll.find_one.reset_mock()
    users_coll.find_one.side_effect = ServerSelectionTimeoutError(
        f"SSL handshake failed: [SSL: TLSV1_ALERT_INTERNAL_ERROR] {private_uid}"
    )
    with patch.object(database, "_get_database", return_value=(None, fake_db)), \
         caplog.at_level("WARNING"):
        with pytest.raises(database.DatabaseConnectionError) as exc_info:
            database.get_user_by_id(private_uid)
    assert exc_info.value.error_code == "tls_handshake_error"
    assert users_coll.find_one.call_count == 1
    assert "tls_detail=tlsv1_alert_internal_error" in caplog.text
    assert private_uid not in caplog.text

    # 5. create_user logs safe diagnostic without leaking email or password hash
    caplog.clear()
    users_coll.insert_one.side_effect = ServerSelectionTimeoutError(
        f"insert failed {private_email} {private_hash}"
    )
    with patch.object(database, "_get_database", return_value=(None, fake_db)), \
         patch.object(database, "_indexes_ensured", True), \
         caplog.at_level("WARNING"):
        with pytest.raises(database.DatabaseConnectionError) as exc_info:
            database.create_user(full_name="Test", email=private_email, password_hash=private_hash)
    assert exc_info.value.error_code == "timeout_or_network_blocked"
    assert "MongoDB create_user failed:" in caplog.text
    for forbidden in (private_email, private_hash, "insert failed"):
        assert forbidden not in caplog.text



