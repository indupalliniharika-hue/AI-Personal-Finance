"""Centralized configuration and reliable .env loading for the backend."""

import os
from pathlib import Path

from dotenv import load_dotenv

# Always resolve paths relative to backend/, regardless of terminal working directory
BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"

# Load backend/.env without overriding variables already set in the environment
load_dotenv(dotenv_path=ENV_PATH, override=False)

# Allow Render/Docker persistent disk paths via env vars; default to local folders in dev
def _resolve_storage_dir(env_name: str, default_path: Path) -> Path:
    raw = os.getenv(env_name, "").strip()
    if raw:
        return Path(raw).expanduser().resolve()
    return default_path


UPLOAD_DIR = _resolve_storage_dir("UPLOAD_DIR", BASE_DIR / "uploads")
VECTOR_STORE_DIR = _resolve_storage_dir("VECTOR_STORE_DIR", BASE_DIR / "vector_store")

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
VECTOR_STORE_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".jpg", ".jpeg", ".png"}
MAX_FILE_SIZE_MB = 10
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024
UPLOAD_CHUNK_SIZE = 1024 * 1024  # 1 MB

DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"
DEFAULT_EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
DEFAULT_MONGO_DB_NAME = "personal_finance_explainer"
DEFAULT_JWT_ALGORITHM = "HS256"
DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES = 15
MAX_LLM_INPUT_CHARS = 15000

PLACEHOLDER_TOKENS = (
    "your_groq_api_key_here",
    "your_mongodb_uri_here",
    "your-secret-placeholder",
    "your_jwt_secret_here",
    "changeme",
    "replace_me",
)


def reload_env() -> None:
    """Reload backend/.env if needed without overwriting explicit env vars."""
    load_dotenv(dotenv_path=ENV_PATH, override=False)


def is_placeholder(value: str) -> bool:
    """Return True if a secret looks empty or still set to a template placeholder."""
    cleaned = value.strip().lower()
    return not cleaned or any(token in cleaned for token in PLACEHOLDER_TOKENS)


def get_groq_api_key() -> str:
    """Return GROQ_API_KEY from environment or empty string if unset."""
    return os.getenv("GROQ_API_KEY", "").strip()


def is_groq_configured() -> bool:
    """Return True when a non-placeholder GROQ_API_KEY is present."""
    return not is_placeholder(get_groq_api_key())


def get_groq_model() -> str:
    """Return the configured Groq model ID."""
    return os.getenv("GROQ_MODEL", DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL


def get_mongo_uri() -> str:
    """Return MONGO_URI from environment or empty string if unset."""
    return os.getenv("MONGO_URI", "").strip()


def is_mongo_configured() -> bool:
    """Return True when a non-placeholder MONGO_URI is present."""
    return not is_placeholder(get_mongo_uri())


def get_mongo_db_name() -> str:
    """Return the MongoDB database name."""
    return os.getenv("MONGO_DB_NAME", DEFAULT_MONGO_DB_NAME).strip() or DEFAULT_MONGO_DB_NAME


def get_embedding_model() -> str:
    """Return the Sentence Transformers embedding model name."""
    return (
        os.getenv("EMBEDDING_MODEL", DEFAULT_EMBEDDING_MODEL).strip()
        or DEFAULT_EMBEDDING_MODEL
    )


def get_tesseract_cmd() -> str:
    """Return optional custom Tesseract executable path."""
    return os.getenv("TESSERACT_CMD", "").strip()


def get_jwt_secret_key() -> str:
    """Return JWT signing secret from environment or empty string if unset."""
    return os.getenv("JWT_SECRET_KEY", "").strip()


def is_jwt_configured() -> bool:
    """Return True when a non-placeholder JWT_SECRET_KEY of safe length is configured."""
    secret = get_jwt_secret_key()
    return not is_placeholder(secret) and len(secret) >= 32


def get_jwt_config_status() -> dict[str, bool]:
    """Return secret-free diagnostic flags for JWT_SECRET_KEY validation."""
    raw = os.getenv("JWT_SECRET_KEY")
    if raw is None:
        return {
            "present": False,
            "length_ok": False,
            "is_placeholder": False,
            "has_wrapping_quotes": False,
            "configured": False,
        }
    stripped = raw.strip()
    has_quotes = len(stripped) >= 2 and stripped[0] == stripped[-1] and stripped[0] in {'"', "'"}
    placeholder = is_placeholder(stripped)
    length_ok = len(stripped) >= 32
    return {
        "present": bool(stripped),
        "length_ok": length_ok,
        "is_placeholder": placeholder,
        "has_wrapping_quotes": has_quotes,
        "configured": bool(stripped) and not placeholder and length_ok,
    }


def get_jwt_algorithm() -> str:
    """Return configured JWT signing algorithm (default HS256)."""
    return os.getenv("JWT_ALGORITHM", DEFAULT_JWT_ALGORITHM).strip() or DEFAULT_JWT_ALGORITHM


def get_access_token_expire_minutes() -> int:
    """Return access token lifetime in minutes (clamped safely to 5-60 for short-lived tokens)."""
    raw = os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", str(DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES)).strip()
    try:
        minutes = int(raw)
    except ValueError:
        minutes = DEFAULT_ACCESS_TOKEN_EXPIRE_MINUTES
    return max(5, min(minutes, 60))


def is_cookie_secure() -> bool:
    """Return True if auth cookies should carry the Secure flag (set true in HTTPS production)."""
    return os.getenv("COOKIE_SECURE", "false").strip().lower() in {"1", "true", "yes"}


DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
)


def get_allowed_origins() -> list[str]:
    """Return explicit CORS origins from ALLOWED_ORIGINS (comma-separated) or local defaults.

    Wildcard '*' is intentionally ignored because credentials/cookies require explicit origins.
    """
    raw = os.getenv("ALLOWED_ORIGINS", "").strip()
    if raw:
        origins = [
            origin.strip().rstrip("/")
            for origin in raw.split(",")
            if origin.strip() and origin.strip() != "*"
        ]
        if origins:
            return origins
    return list(DEFAULT_ALLOWED_ORIGINS)


def get_cookie_samesite() -> str:
    """Return SameSite policy for auth cookies."""
    val = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
    return val if val in {"lax", "strict", "none"} else "lax"
