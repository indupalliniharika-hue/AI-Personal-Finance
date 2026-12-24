"""Authentication API routes: register, login, current user profile, and logout."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from config import get_cookie_samesite, is_cookie_secure
from models import UserLoginRequest, UserRegisterRequest
from services.auth_service import (
    ACCESS_COOKIE_NAME,
    AuthConfigurationError,
    CSRF_COOKIE_NAME,
    check_login_rate_limit,
    clear_auth_cookies,
    create_access_token,
    decode_access_token,
    extract_token_from_request,
    generate_csrf_token,
    get_current_user,
    hash_password,
    public_user_profile,
    record_failed_login,
    reset_login_rate_limit,
    revoke_token,
    set_auth_cookies,
    validate_email_address,
    validate_password_strength,
    verify_password,
)
from services.database import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    DuplicateUserError,
    create_user,
    get_user_by_email,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/register", status_code=201)
def register_user(payload: UserRegisterRequest, response: Response):
    """Register a new user account with Argon2id password hashing and issue an HttpOnly JWT cookie."""
    full_name = payload.full_name.strip()
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Full name must be at least 2 characters.")

    try:
        normalized_email = validate_email_address(payload.email)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")

    try:
        validate_password_strength(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    password_hash = hash_password(payload.password)
    try:
        user_doc = create_user(
            full_name=full_name,
            email=normalized_email,
            password_hash=password_hash,
        )
    except DuplicateUserError as exc:
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from exc
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    try:
        token, _, max_age = create_access_token(user_doc["user_id"], user_doc["email"])
    except AuthConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    csrf_token = generate_csrf_token()
    set_auth_cookies(response, token, csrf_token, max_age)

    return {
        "status": "registered",
        "user": public_user_profile(user_doc),
        "expires_in": max_age,
    }


@router.post("/login")
def login_user(payload: UserLoginRequest, request: Request, response: Response):
    """Verify credentials with Argon2id, enforce rate limiting, and issue an HttpOnly JWT cookie."""
    client_ip = _client_ip(request)
    try:
        normalized_email = validate_email_address(payload.email)
    except ValueError:
        record_failed_login(payload.email, client_ip)
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    check_login_rate_limit(normalized_email, client_ip)

    try:
        user_doc = get_user_by_email(normalized_email)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if (
        not user_doc
        or not user_doc.get("is_active", True)
        or not verify_password(payload.password, str(user_doc.get("password_hash", "")))
    ):
        record_failed_login(normalized_email, client_ip)
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    reset_login_rate_limit(normalized_email, client_ip)

    try:
        token, _, max_age = create_access_token(user_doc["user_id"], user_doc["email"])
    except AuthConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    csrf_token = generate_csrf_token()
    set_auth_cookies(response, token, csrf_token, max_age)

    return {
        "status": "authenticated",
        "user": public_user_profile(user_doc),
        "expires_in": max_age,
    }


@router.get("/me")
def get_me(
    request: Request,
    response: Response,
    current_user: dict = Depends(get_current_user),
):
    """Return the currently authenticated user's public profile."""
    # Ensure CSRF cookie exists when authenticated by cookie
    if request.cookies.get(ACCESS_COOKIE_NAME) and not request.cookies.get(CSRF_COOKIE_NAME):
        response.set_cookie(
            key=CSRF_COOKIE_NAME,
            value=generate_csrf_token(),
            httponly=False,
            secure=is_cookie_secure(),
            samesite=get_cookie_samesite(),
            path="/",
        )
    return {"user": current_user}


@router.post("/logout")
def logout_user(request: Request, response: Response):
    """Revoke the current access token (if valid) and clear auth + CSRF cookies."""
    token, _ = extract_token_from_request(request)
    if token:
        try:
            payload = decode_access_token(token)
            revoke_token(str(payload.get("jti", "")), float(payload.get("exp", 0)))
        except (HTTPException, AuthConfigurationError):
            pass

    clear_auth_cookies(response)
    return {"status": "logged_out", "message": "You have been logged out securely."}
