"""User session endpoints backed by MongoDB."""

from fastapi import APIRouter, HTTPException

from models import SessionCreateRequest
from services.database import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    create_session,
    get_session,
)

router = APIRouter(tags=["Sessions"])


@router.post("/sessions", status_code=201)
def create_user_session(payload: SessionCreateRequest):
    """Create a user session record in MongoDB."""
    try:
        session = create_session(
            label=payload.label,
            document_filenames=payload.document_filenames,
        )
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return {"status": "created", "session": session}


@router.get("/sessions/{session_id}")
def fetch_user_session(session_id: str):
    """Retrieve a user session record from MongoDB."""
    cleaned_id = session_id.strip()
    if not cleaned_id or not cleaned_id.isalnum():
        raise HTTPException(status_code=400, detail="Invalid session ID.")

    try:
        session = get_session(cleaned_id)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    return {"status": "found", "session": session}
