"""Comprehensive authentication, authorization, CSRF, cookie, rate-limit, and user-isolation tests.

Covers all 15 required security scenarios using REAL Argon2id password hashing,
REAL PyJWT signing & verification, REAL HttpOnly cookies + double-submit CSRF tokens,
and an in-memory MongoDB stand-in (so tests never modify production Atlas data).
"""

import io
import shutil
import sys
import time
from pathlib import Path
from unittest.mock import patch

import jwt
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config
import utils
from main import app
from services import auth_service, database, rag_service
from tests.test_backend import build_pdf_bytes


class _FakeDB:
    """In-memory multi-user store verifying strict user_id filtering in every route."""

    def __init__(self):
        self.users: dict[str, dict] = {}
        self.documents: dict[tuple[str, str], dict] = {}
        self.summaries: list[dict] = []
        self.chats: list[dict] = []
        self.budgets: dict[str, dict] = {}
        self.plans: dict[tuple[str, str], dict] = {}
        self.sessions: dict[str, dict] = {}

    def create_user(self, *, full_name: str, email: str, password_hash: str) -> dict:
        norm = email.strip().lower()
        for u in self.users.values():
            if u["email_normalized"] == norm:
                raise database.DuplicateUserError("An account with this email already exists.")
        uid = f"user{len(self.users) + 1:04d}"
        doc = {
            "user_id": uid,
            "full_name": full_name,
            "email": norm,
            "email_normalized": norm,
            "password_hash": password_hash,
            "is_active": True,
            "created_at": "2026-12-24T10:00:00+00:00",
            "updated_at": "2026-12-24T10:00:00+00:00",
        }
        self.users[uid] = doc
        return dict(doc)

    def get_user_by_email(self, email: str) -> dict | None:
        norm = email.strip().lower()
        for u in self.users.values():
            if u["email_normalized"] == norm:
                return dict(u)
        return None

    def get_user_by_id(self, user_id: str) -> dict | None:
        doc = self.users.get(user_id)
        return dict(doc) if doc else None

    def save_document_metadata(self, **kwargs):
        uid = kwargs.get("user_id") or ""
        name = kwargs["saved_filename"]
        rec = {**kwargs, "uploaded_at": "2026-12-24T10:00:00+00:00"}
        self.documents[(uid, name)] = rec
        return rec

    def list_document_records(self, user_id=None):
        return [dict(v) for (uid, _), v in self.documents.items() if uid == user_id]

    def get_document_record(self, saved_filename, user_id=None):
        rec = self.documents.get((user_id or "", saved_filename))
        return dict(rec) if rec else None

    def delete_document_record(self, saved_filename, user_id=None):
        existed = self.documents.pop((user_id or "", saved_filename), None) is not None
        self.summaries = [
            s for s in self.summaries if not (s["user_id"] == user_id and s["saved_filename"] == saved_filename)
        ]
        self.chats = [
            c for c in self.chats if not (c["user_id"] == user_id and c["saved_filename"] == saved_filename)
        ]
        return existed

    def save_summary_record(self, *, saved_filename, model, summary, user_id=None):
        rec = {
            "summary_id": f"sum{len(self.summaries) + 1}",
            "saved_filename": saved_filename,
            "model": model,
            "summary": summary,
            "user_id": user_id,
            "created_at": "2026-12-24T10:05:00+00:00",
        }
        self.summaries.append(rec)
        return dict(rec)

    def get_summary_history(self, saved_filename, user_id=None):
        return [dict(s) for s in self.summaries if s["user_id"] == user_id and s["saved_filename"] == saved_filename]

    def list_recent_summaries(self, limit=10, user_id=None):
        return [dict(s) for s in self.summaries if s["user_id"] == user_id][:limit]

    def list_chat_messages(self, saved_filename, limit=50, user_id=None):
        return [dict(c) for c in self.chats if c["user_id"] == user_id and c["saved_filename"] == saved_filename][:limit]

    def clear_chat_messages(self, saved_filename, user_id=None):
        before = len(self.chats)
        self.chats = [c for c in self.chats if not (c["user_id"] == user_id and c["saved_filename"] == saved_filename)]
        return before - len(self.chats)

    def save_budget_entry(self, entry):
        eid = f"b{len(self.budgets) + 1}"
        rec = {**entry, "entry_id": eid, "created_at": "2026-12-24T10:00:00+00:00"}
        self.budgets[eid] = rec
        return dict(rec)

    def list_budget_entries(self, profile_id="default", user_id=None):
        return [dict(b) for b in self.budgets.values() if b["user_id"] == user_id and b["profile_id"] == profile_id]

    def update_budget_entry(self, entry_id, updates, user_id=None):
        b = self.budgets.get(entry_id)
        if not b or b["user_id"] != user_id:
            return None
        b.update(updates)
        return dict(b)

    def delete_budget_entry(self, entry_id, user_id=None):
        b = self.budgets.get(entry_id)
        if not b or b["user_id"] != user_id:
            return False
        del self.budgets[entry_id]
        return True

    def upsert_budget_plan(self, profile_id, plan_data, user_id=None):
        rec = {**plan_data, "profile_id": profile_id, "user_id": user_id}
        self.plans[(user_id or "", profile_id)] = rec
        return dict(rec)

    def get_budget_plan(self, profile_id="default", user_id=None):
        rec = self.plans.get((user_id or "", profile_id))
        return dict(rec) if rec else None


@pytest.fixture
def auth_env(monkeypatch):
    monkeypatch.setenv("JWT_SECRET_KEY", "test-secret-key-at-least-32-characters-long-xyz!")
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "15")
    auth_service.clear_all_rate_limits_and_revocations()
    app.dependency_overrides.clear()

    fake = _FakeDB()
    created_user_dirs: list[Path] = []

    with patch("routers.auth.create_user", side_effect=fake.create_user), \
         patch("routers.auth.get_user_by_email", side_effect=fake.get_user_by_email), \
         patch("services.database.get_user_by_id", side_effect=fake.get_user_by_id), \
         patch("services.database.save_document_metadata", side_effect=fake.save_document_metadata), \
         patch("services.database.update_document_status", return_value=True), \
         patch("routers.documents.list_document_records", side_effect=fake.list_document_records), \
         patch("routers.documents.get_document_record", side_effect=fake.get_document_record), \
         patch("routers.documents.delete_document_record", side_effect=fake.delete_document_record), \
         patch("routers.documents.get_summary_history", side_effect=fake.get_summary_history), \
         patch("routers.analysis.get_document_record", side_effect=fake.get_document_record), \
         patch("routers.analysis.list_chat_messages", side_effect=fake.list_chat_messages), \
         patch("routers.analysis.clear_chat_messages", side_effect=fake.clear_chat_messages), \
         patch("routers.finance.list_document_records", side_effect=fake.list_document_records), \
         patch("routers.finance.list_recent_summaries", side_effect=fake.list_recent_summaries), \
         patch("routers.finance.save_budget_entry", side_effect=fake.save_budget_entry), \
         patch("routers.finance.list_budget_entries", side_effect=fake.list_budget_entries), \
         patch("routers.finance.update_budget_entry", side_effect=fake.update_budget_entry), \
         patch("routers.finance.delete_budget_entry", side_effect=fake.delete_budget_entry), \
         patch("routers.finance.upsert_budget_plan", side_effect=fake.upsert_budget_plan), \
         patch("routers.finance.get_budget_plan", side_effect=fake.get_budget_plan):
        yield fake, created_user_dirs

    auth_service.clear_all_rate_limits_and_revocations()
    for uid in list(fake.users.keys()):
        udir = utils.get_user_upload_dir(uid, create=False)
        if udir.exists():
            shutil.rmtree(udir, ignore_errors=True)
        vdir = config.VECTOR_STORE_DIR / "users" / uid
        if vdir.exists():
            shutil.rmtree(vdir, ignore_errors=True)


def _csrf_headers(c: TestClient) -> dict[str, str]:
    token = c.cookies.get(auth_service.CSRF_COOKIE_NAME, "")
    return {auth_service.CSRF_HEADER_NAME: token} if token else {}


def test_register_duplicate_login_invalid_csrf_logout_and_expiry(auth_env):
    fake, _ = auth_env
    c = TestClient(app)

    # 1. Weak passwords rejected (Pydantic min_length -> 422, missing digit -> 400)
    assert c.post("/auth/register", json={
        "full_name": "Alice Smith", "email": "alice@example.com", "password": "short", "confirm_password": "short"
    }).status_code in (400, 422)
    assert c.post("/auth/register", json={
        "full_name": "Alice Smith", "email": "alice@example.com", "password": "PasswordOnly", "confirm_password": "PasswordOnly"
    }).status_code == 400

    # 2. Password mismatch rejected
    assert c.post("/auth/register", json={
        "full_name": "Alice Smith", "email": "alice@example.com", "password": "Password1", "confirm_password": "Password2"
    }).status_code == 400

    # 3. Register new user (Argon2id hash + HttpOnly cookie + CSRF cookie, NO password_hash leaked)
    r_reg = c.post("/auth/register", json={
        "full_name": "Alice Smith",
        "email": "Alice@Example.com",
        "password": "Password123",
        "confirm_password": "Password123",
    })
    assert r_reg.status_code == 201, r_reg.text
    body = r_reg.json()
    assert body["user"]["email"] == "alice@example.com"
    assert "password_hash" not in r_reg.text
    assert "Password123" not in r_reg.text
    # Stored password uses Argon2id
    stored = fake.get_user_by_email("alice@example.com")
    assert stored["password_hash"].startswith("$argon2id$")
    assert auth_service.ACCESS_COOKIE_NAME in c.cookies
    assert auth_service.CSRF_COOKIE_NAME in c.cookies
    # HttpOnly flag set on access_token cookie
    set_cookie_hdr = " ".join(r_reg.headers.get_list("set-cookie"))
    assert "HttpOnly" in set_cookie_hdr

    # 4. Duplicate email rejected with 409
    r_dup = c.post("/auth/register", json={
        "full_name": "Alice Clone",
        "email": "alice@example.com",
        "password": "Password123",
        "confirm_password": "Password123",
    })
    assert r_dup.status_code == 409

    # 5. GET /auth/me works after registration
    assert c.get("/auth/me").status_code == 200
    assert c.get("/auth/me").json()["user"]["full_name"] == "Alice Smith"

    # 6. Logout revokes JWT and clears cookies
    r_out = c.post("/auth/logout")
    assert r_out.status_code == 200
    assert c.get("/auth/me").status_code == 401

    # 7. Login with incorrect password returns 401 (and never reveals whether email exists)
    assert c.post("/auth/login", json={"email": "alice@example.com", "password": "WrongPassword1"}).status_code == 401
    assert c.post("/auth/login", json={"email": "nobody@example.com", "password": "WrongPassword1"}).status_code == 401

    # 8. Login with valid credentials succeeds
    r_login = c.post("/auth/login", json={"email": "alice@example.com", "password": "Password123"})
    assert r_login.status_code == 200
    assert r_login.json()["user"]["full_name"] == "Alice Smith"

    # 9. State-changing cookie request WITHOUT CSRF header is rejected (403)
    r_no_csrf = c.post(
        "/budget/entries",
        json={"entry_type": "income", "label": "Salary", "amount": 50000},
    )
    assert r_no_csrf.status_code == 403

    # 10. With valid CSRF header, state-changing request succeeds
    r_with_csrf = c.post(
        "/budget/entries",
        json={"entry_type": "income", "label": "Salary", "amount": 50000},
        headers=_csrf_headers(c),
    )
    assert r_with_csrf.status_code == 201

    # 11. Expired JWT rejected with 401
    expired_token = jwt.encode(
        {
            "sub": stored["user_id"],
            "email": stored["email"],
            "jti": "expiredjti1",
            "type": "access",
            "iat": int(time.time()) - 3600,
            "exp": int(time.time()) - 60,
        },
        config.get_jwt_secret_key(),
        algorithm="HS256",
    )
    anon = TestClient(app)
    assert anon.get("/dashboard/overview", headers={"Authorization": f"Bearer {expired_token}"}).status_code == 401
    assert anon.get("/dashboard/overview", headers={"Authorization": "Bearer not-a-valid-jwt"}).status_code == 401

    # 12. Rate limiting after repeated failed logins
    for _ in range(5):
        c.post("/auth/login", json={"email": "victim@example.com", "password": "BadPassword1"})
    r_rl = c.post("/auth/login", json={"email": "victim@example.com", "password": "BadPassword1"})
    assert r_rl.status_code == 429


def test_unauthenticated_access_blocked_on_protected_apis(auth_env):
    anon = TestClient(app)
    # Public routes stay open
    assert anon.get("/").status_code == 200
    assert anon.get("/health").status_code == 200
    assert anon.get("/languages").status_code == 200

    # Protected APIs reject unauthenticated callers with 401
    assert anon.get("/auth/me").status_code == 401
    assert anon.get("/dashboard/overview").status_code == 401
    assert anon.get("/documents").status_code == 401
    assert anon.post("/upload", files={"file": ("a.pdf", io.BytesIO(build_pdf_bytes(["hi"])), "application/pdf")}).status_code == 401
    assert anon.get("/budget/overview").status_code == 401
    assert anon.get("/budget/entries").status_code == 401
    assert anon.get("/financial-health-score").status_code == 401
    assert anon.post("/detect-language", json={"text": "hello world"}).status_code == 401
    assert anon.post("/compare", json={"first_filename": "a.pdf", "second_filename": "b.pdf"}).status_code == 401
    assert anon.get("/report/a.pdf").status_code == 401
    assert anon.post("/ask/a.pdf", json={"question": "What is EMI?"}).status_code == 401


def test_strict_user_data_isolation_across_documents_chat_budget_and_health(auth_env):
    fake, _ = auth_env
    alice = TestClient(app)
    bob = TestClient(app)

    alice.post("/auth/register", json={
        "full_name": "Alice", "email": "alice@test.com", "password": "Password1", "confirm_password": "Password1"
    })
    bob.post("/auth/register", json={
        "full_name": "Bob", "email": "bob@test.com", "password": "Password1", "confirm_password": "Password1"
    })

    # Alice uploads a document
    r_up = alice.post(
        "/upload",
        files={"file": ("alice_loan.pdf", io.BytesIO(build_pdf_bytes(["Principal Amount: Rs. 500,000\nEMI: Rs. 10,000"])), "application/pdf")},
        headers=_csrf_headers(alice),
    )
    assert r_up.status_code == 200
    alice_file = r_up.json()["saved_filename"]

    # Bob's document list MUST NOT contain Alice's file
    assert alice.get("/documents").json()["count"] == 1
    assert bob.get("/documents").json()["count"] == 0

    # Bob CANNOT access, extract, summarize, report, chat-history, or delete Alice's file by guessing filename!
    assert bob.get(f"/documents/{alice_file}").status_code == 404
    assert bob.post(f"/extract/{alice_file}", headers=_csrf_headers(bob)).status_code == 404
    assert bob.post(f"/financial-info/{alice_file}?use_ai=false", headers=_csrf_headers(bob)).status_code == 404
    assert bob.get(f"/report/{alice_file}?use_ai=false").status_code == 404
    assert bob.get(f"/chat/history/{alice_file}").status_code == 404
    assert bob.delete(f"/documents/{alice_file}", headers=_csrf_headers(bob)).status_code == 404

    # Alice saves chat message & budget entries
    alice_uid = fake.get_user_by_email("alice@test.com")["user_id"]
    fake.chats.append({
        "message_id": "m1",
        "saved_filename": alice_file,
        "user_id": alice_uid,
        "question": "My EMI?",
        "answer": "Rs. 10,000",
        "language_code": "en",
        "answer_found": True,
        "sources": [],
    })
    assert alice.get(f"/chat/history/{alice_file}").json()["count"] == 1

    # Alice adds income & expenses -> calculated health score
    r_inc = alice.post(
        "/budget/entries",
        json={"entry_type": "income", "label": "Salary", "amount": 100000, "frequency": "recurring"},
        headers=_csrf_headers(alice),
    )
    alice.post(
        "/budget/entries",
        json={"entry_type": "expense", "category": "Housing", "label": "Rent", "amount": 30000, "frequency": "recurring"},
        headers=_csrf_headers(alice),
    )
    alice_entry_id = r_inc.json()["entry"]["entry_id"]

    # Bob's budget, dashboard, and health score MUST remain empty / isolated
    assert bob.get("/budget/entries").json()["count"] == 0
    assert bob.get("/dashboard/overview").json()["document_count"] == 0
    assert bob.get("/financial-health-score").json()["status"] == "insufficient_data"
    assert bob.delete(f"/budget/entries/{alice_entry_id}", headers=_csrf_headers(bob)).status_code == 404
    assert bob.put(f"/budget/entries/{alice_entry_id}", json={"amount": 1}, headers=_csrf_headers(bob)).status_code == 404

    # Alice sees her own calculated score & dashboard
    assert alice.get("/financial-health-score").json()["status"] == "calculated"
    assert alice.get("/dashboard/overview").json()["document_count"] == 1

    # Alice CAN delete her own document cleanly
    assert alice.delete(f"/documents/{alice_file}", headers=_csrf_headers(alice)).status_code == 200
    assert alice.get("/documents").json()["count"] == 0
