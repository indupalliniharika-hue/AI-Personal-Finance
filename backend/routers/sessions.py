"""User session endpoints backed by MongoDB (user-scoped)."""

from fastapi import APIRouter, Depends, HTTPException

from models import SessionCreateRequest
from services.auth_service import get_current_user
from services.database import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    create_session,
    get_session,
)

router = APIRouter(tags=["Sessions"])


@router.post("/sessions", status_code=201)
def create_user_session(
    payload: SessionCreateRequest,
    current_user: dict = Depends(get_current_user),
):
    """Create a user session record in MongoDB owned by the authenticated user."""
    try:
        session = create_session(
            label=payload.label,
            document_filenames=payload.document_filenames,
            user_id=str(current_user["user_id"]),
        )
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return {"status": "created", "session": session}


@router.get("/sessions/{session_id}")
def fetch_user_session(
    session_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Retrieve a user session record owned by the authenticated user."""
    cleaned_id = session_id.strip()
    if not cleaned_id or not cleaned_id.isalnum():
        raise HTTPException(status_code=400, detail="Invalid session ID.")

    try:
        session = get_session(cleaned_id, user_id=str(current_user["user_id"]))
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    return {"status": "found", "session": session}
