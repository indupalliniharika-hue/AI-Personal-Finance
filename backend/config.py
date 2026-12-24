"""Centralized configuration and reliable .env loading for the backend."""

import os
from pathlib import Path

from dotenv import load_dotenv

# Always resolve paths relative to backend/, regardless of terminal working directory
BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
UPLOAD_DIR = BASE_DIR / "uploads"
VECTOR_STORE_DIR = BASE_DIR / "vector_store"

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
VECTOR_STORE_DIR.mkdir(parents=True, exist_ok=True)

# Load backend/.env without overriding variables already set in the environment
load_dotenv(dotenv_path=ENV_PATH, override=False)

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".jpg", ".jpeg", ".png"}
MAX_FILE_SIZE_MB = 10
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024
UPLOAD_CHUNK_SIZE = 1024 * 1024  # 1 MB

DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"
DEFAULT_EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
DEFAULT_MONGO_DB_NAME = "personal_finance_explainer"
MAX_LLM_INPUT_CHARS = 15000

PLACEHOLDER_TOKENS = (
    "your_groq_api_key_here",
    "your_mongodb_uri_here",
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
