"""Authentication security service: Argon2id hashing, JWT, HttpOnly cookies, CSRF, rate limiting."""

import hmac
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Any
from uuid import uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import HTTPException, Request, Response

from config import (
    get_access_token_expire_minutes,
    get_cookie_samesite,
    get_jwt_algorithm,
    get_jwt_secret_key,
    is_cookie_secure,
    is_jwt_configured,
)

ACCESS_COOKIE_NAME = "access_token"
CSRF_COOKIE_NAME = "csrf_token"
CSRF_HEADER_NAME = "x-csrf-token"

_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
_STATE_CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

_hasher = PasswordHasher()  # OWASP-recommended Argon2id defaults

# In-memory token revocation list (jti -> exp timestamp) & login rate limiter.
# Note: For multi-worker production deployments, back these with Redis or MongoDB TTL collections.
_revoked_jtis: dict[str, float] = {}
_revoked_lock = Lock()

_LOGIN_MAX_ATTEMPTS = 5
_LOGIN_WINDOW_SECONDS = 15 * 60
_login_attempts: dict[str, list[float]] = {}
_rate_lock = Lock()


class AuthConfigurationError(Exception):
    """Raised when JWT_SECRET_KEY is missing or unsafe."""


def normalize_email(email: str) -> str:
    """Normalize an email address for uniqueness checks and lookups."""
    return (email or "").strip().lower()


def validate_email_address(email: str) -> str:
    """Validate and return normalized email address."""
    cleaned = normalize_email(email)
    if not cleaned or len(cleaned) > 254 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Please enter a valid email address.")
    return cleaned


def validate_password_strength(password: str) -> None:
    """Enforce a sensible password policy (min 8 chars, at least 1 letter and 1 digit)."""
    if not password or len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(password) > 128:
        raise ValueError("Password must be 128 characters or fewer.")
    if not re.search(r"[A-Za-z]", password):
        raise ValueError("Password must include at least one letter.")
    if not re.search(r"\d", password):
        raise ValueError("Password must include at least one number.")


def hash_password(plain_password: str) -> str:
    """Hash a password using Argon2id."""
    return _hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a password against a stored Argon2id hash using constant-time comparison."""
    try:
        return _hasher.verify(password_hash, plain_password)
    except (VerifyMismatchError, InvalidHashError, Exception):
        return False


def _require_jwt_secret() -> str:
    if not is_jwt_configured():
        raise AuthConfigurationError(
            "Authentication is not properly configured on the server. "
            "Set a strong random JWT_SECRET_KEY (at least 32 characters) in backend/.env."
        )
    return get_jwt_secret_key()


def create_access_token(user_id: str, email: str) -> tuple[str, str, int]:
    """Create a short-lived signed JWT access token.

    Returns (token_str, jti, expires_in_seconds).
    """
    secret = _require_jwt_secret()
    algorithm = get_jwt_algorithm()
    expire_minutes = get_access_token_expire_minutes()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=expire_minutes)
    jti = uuid4().hex

    payload = {
        "sub": user_id,
        "email": normalize_email(email),
        "jti": jti,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, secret, algorithm=algorithm)
    return token, jti, expire_minutes * 60


def decode_access_token(token: str) -> dict[str, Any]:
    """Verify JWT signature, expiry, subject, and token type."""
    secret = _require_jwt_secret()
    algorithm = get_jwt_algorithm()
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[algorithm],
            options={"require": ["sub", "exp", "iat", "jti"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=401, detail="Your session has expired. Please log in again.") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="Invalid authentication token.") from exc

    if payload.get("type") != "access" or not isinstance(payload.get("sub"), str) or not payload["sub"].strip():
        raise HTTPException(status_code=401, detail="Invalid authentication token payload.")

    jti = str(payload.get("jti", ""))
    if is_token_revoked(jti):
        raise HTTPException(status_code=401, detail="This session has been logged out. Please log in again.")

    return payload


def _prune_revoked(now: float) -> None:
    expired = [k for k, exp in _revoked_jtis.items() if exp <= now]
    for k in expired:
        _revoked_jtis.pop(k, None)


def revoke_token(jti: str, exp_timestamp: float) -> None:
    """Mark a token ID as revoked until its natural expiration."""
    if not jti:
        return
    with _revoked_lock:
        now = time.time()
        _prune_revoked(now)
        _revoked_jtis[jti] = float(exp_timestamp)


def is_token_revoked(jti: str) -> bool:
    if not jti:
        return True
    with _revoked_lock:
        _prune_revoked(time.time())
        return jti in _revoked_jtis


def _rate_key(email: str, client_ip: str) -> str:
    return f"{normalize_email(email)}|{client_ip or 'unknown'}"


def check_login_rate_limit(email: str, client_ip: str) -> None:
    """Reject login attempts with HTTP 429 after too many recent failures."""
    key = _rate_key(email, client_ip)
    now = time.time()
    with _rate_lock:
        recent = [t for t in _login_attempts.get(key, []) if now - t < _LOGIN_WINDOW_SECONDS]
        _login_attempts[key] = recent
        if len(recent) >= _LOGIN_MAX_ATTEMPTS:
            retry_after = max(1, int(_LOGIN_WINDOW_SECONDS - (now - recent[0])))
            raise HTTPException(
                status_code=429,
                detail="Too many failed login attempts. Please wait a few minutes and try again.",
                headers={"Retry-After": str(retry_after)},
            )


def record_failed_login(email: str, client_ip: str) -> None:
    key = _rate_key(email, client_ip)
    now = time.time()
    with _rate_lock:
        recent = [t for t in _login_attempts.get(key, []) if now - t < _LOGIN_WINDOW_SECONDS]
        recent.append(now)
        _login_attempts[key] = recent


def reset_login_rate_limit(email: str, client_ip: str) -> None:
    key = _rate_key(email, client_ip)
    with _rate_lock:
        _login_attempts.pop(key, None)


def clear_all_rate_limits_and_revocations() -> None:
    """Helper used only by automated test fixtures to isolate tests cleanly."""
    with _rate_lock:
        _login_attempts.clear()
    with _revoked_lock:
        _revoked_jtis.clear()


def generate_csrf_token() -> str:
    """Generate a cryptographically random CSRF double-submit token."""
    return secrets.token_urlsafe(32)


def set_auth_cookies(response: Response, access_token: str, csrf_token: str, max_age_seconds: int) -> None:
    """Attach HttpOnly JWT access cookie and readable double-submit CSRF cookie."""
    secure = is_cookie_secure()
    samesite = get_cookie_samesite()

    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure,
        samesite=samesite,
        max_age=max_age_seconds,
        path="/",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=secure,
        samesite=samesite,
        max_age=max_age_seconds,
        path="/",
    )


def clear_auth_cookies(response: Response) -> None:
    """Expire auth and CSRF cookies cleanly on logout using matching security attributes."""
    secure = is_cookie_secure()
    samesite = get_cookie_samesite()
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )
    response.delete_cookie(
        key=CSRF_COOKIE_NAME,
        path="/",
        httponly=False,
        secure=secure,
        samesite=samesite,
    )


def extract_token_from_request(request: Request) -> tuple[str | None, str]:
    """Extract JWT from Authorization Bearer header or HttpOnly cookie.

    Returns (token, source) where source is 'bearer', 'cookie', or 'none'.
    Never accepts tokens in URL query parameters.
    """
    auth_header = request.headers.get("authorization", "").strip()
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token, "bearer"

    cookie_token = request.cookies.get(ACCESS_COOKIE_NAME)
    if cookie_token:
        return cookie_token, "cookie"

    return None, "none"


def _verify_csrf_for_cookie_auth(request: Request) -> None:
    """Enforce double-submit CSRF protection on state-changing cookie-authenticated requests."""
    if request.method.upper() not in _STATE_CHANGING_METHODS:
        return
    cookie_csrf = request.cookies.get(CSRF_COOKIE_NAME, "")
    header_csrf = request.headers.get(CSRF_HEADER_NAME, "")
    if not cookie_csrf or not header_csrf or not hmac.compare_digest(cookie_csrf, header_csrf):
        raise HTTPException(
            status_code=403,
            detail="CSRF verification failed. Please refresh the page and try again.",
        )


def public_user_profile(user_doc: dict[str, Any]) -> dict[str, Any]:
    """Strip password_hash and internal fields before returning a user object."""
    return {
        "user_id": str(user_doc["user_id"]),
        "full_name": str(user_doc["full_name"]),
        "email": str(user_doc["email"]),
        "is_active": bool(user_doc.get("is_active", True)),
        "created_at": user_doc.get("created_at"),
        "updated_at": user_doc.get("updated_at"),
    }


def get_current_user(request: Request) -> dict[str, Any]:
    """FastAPI dependency returning the authenticated user profile from a verified JWT."""
    from services.database import (
        DatabaseConfigurationError,
        DatabaseConnectionError,
        get_user_by_id,
    )

    token, source = extract_token_from_request(request)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required. Please log in.")

    try:
        payload = decode_access_token(token)
    except AuthConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if source == "cookie":
        _verify_csrf_for_cookie_auth(request)

    user_id = str(payload["sub"])
    try:
        user_doc = get_user_by_id(user_id)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if not user_doc or not user_doc.get("is_active", True):
        raise HTTPException(status_code=401, detail="Account not found or inactive. Please log in again.")

    return public_user_profile(user_doc)
