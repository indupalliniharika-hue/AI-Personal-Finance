"""Shared filename validation, upload storage, and safe file helpers."""

from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile

from config import (
    ALLOWED_EXTENSIONS,
    MAX_FILE_SIZE_BYTES,
    MAX_FILE_SIZE_MB,
    UPLOAD_CHUNK_SIZE,
    UPLOAD_DIR,
)


def allowed_types_label() -> str:
    """Return sorted human-readable list of allowed document extensions."""
    return ", ".join(sorted(ext.lstrip(".").upper() for ext in ALLOWED_EXTENSIONS))


def validate_filename(filename: str) -> str:
    """Validate that a filename is safe and has a supported extension."""
    if (
        not filename
        or not filename.strip()
        or filename in {".", ".."}
        or "/" in filename
        or "\\" in filename
        or "\x00" in filename
        or ".." in filename
        or Path(filename).name != filename
    ):
        raise HTTPException(status_code=400, detail="Invalid filename.")

    file_extension = Path(filename).suffix.lower()
    if file_extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported file type '{file_extension or 'unknown'}'. "
                f"Allowed types: {allowed_types_label()}."
            ),
        )
    return file_extension


def _validate_user_id_segment(user_id: str) -> str:
    """Validate user_id so it is strictly safe as a single directory segment."""
    cleaned = (user_id or "").strip()
    if not cleaned or not cleaned.replace("-", "").replace("_", "").isalnum():
        raise HTTPException(status_code=400, detail="Invalid user identifier.")
    return cleaned


def get_user_upload_dir(user_id: str, create: bool = True) -> Path:
    """Return the isolated upload directory for an authenticated user."""
    safe_uid = _validate_user_id_segment(user_id)
    base = UPLOAD_DIR.resolve()
    users_root = (base / "users").resolve()
    user_dir = (users_root / safe_uid).resolve()
    if not user_dir.is_relative_to(users_root) or user_dir.parent != users_root:
        raise HTTPException(status_code=400, detail="Invalid user storage path.")
    if create:
        user_dir.mkdir(parents=True, exist_ok=True)
    return user_dir


def resolve_upload_path(
    filename: str,
    must_exist: bool = True,
    *,
    user_id: str | None = None,
) -> Path:
    """Safely validate a filename and resolve it strictly inside the allowed uploads folder.

    When `user_id` is supplied, resolution is restricted to `backend/uploads/users/<user_id>/`
    so users can never access legacy unowned files or another user's uploads.
    """
    validate_filename(filename)

    if user_id is not None:
        base_dir = get_user_upload_dir(user_id, create=False).resolve()
    else:
        base_dir = UPLOAD_DIR.resolve()

    file_path = (base_dir / filename).resolve()

    if not file_path.is_relative_to(base_dir) or file_path.parent != base_dir:
        raise HTTPException(status_code=400, detail="Invalid file path.")

    if must_exist and (not file_path.exists() or not file_path.is_file()):
        raise HTTPException(status_code=404, detail="File not found.")

    return file_path


async def save_uploaded_file(
    file: UploadFile,
    *,
    user_id: str | None = None,
) -> dict[str, object]:
    """Validate and stream an UploadFile into the user's upload directory with a unique filename."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided.")

    original_filename = Path(file.filename).name
    file_extension = Path(original_filename).suffix.lower()

    if file_extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported file type '{file_extension or 'unknown'}'. "
                f"Allowed types: {allowed_types_label()}."
            ),
        )

    target_dir = get_user_upload_dir(user_id, create=True) if user_id is not None else UPLOAD_DIR
    saved_filename = f"{uuid4().hex}{file_extension}"
    file_path = target_dir / saved_filename

    total_size = 0
    try:
        with file_path.open("wb") as buffer:
            while True:
                chunk = await file.read(UPLOAD_CHUNK_SIZE)
                if not chunk:
                    break

                total_size += len(chunk)
                if total_size > MAX_FILE_SIZE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File is too large. Maximum allowed size is {MAX_FILE_SIZE_MB} MB.",
                    )

                buffer.write(chunk)

        if total_size == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    except HTTPException:
        if file_path.exists():
            file_path.unlink()
        raise
    except OSError as exc:
        if file_path.exists():
            file_path.unlink()
        raise HTTPException(
            status_code=500,
            detail="Failed to save the uploaded file on the server.",
        ) from exc
    finally:
        await file.close()

    return {
        "original_filename": original_filename,
        "saved_filename": saved_filename,
        "file_type": file_extension.lstrip(".").upper(),
        "file_size_bytes": total_size,
        "upload_status": "success",
    }
