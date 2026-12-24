"""Pydantic request and response models for the backend API."""

from typing import Literal

from pydantic import BaseModel, Field


class QuestionRequest(BaseModel):
    """Request body for RAG-based document question answering."""

    question: str = Field(..., min_length=2, max_length=1000, description="Question about the uploaded document.")
    top_k: int = Field(default=4, ge=1, le=10, description="Maximum number of relevant chunks to retrieve.")
    additional_filenames: list[str] = Field(
        default_factory=list,
        max_length=10,
        description="Optional extra saved filenames to include for multi-document RAG question answering.",
    )
    response_language: str | None = Field(
        default=None,
        max_length=40,
        description="Optional preferred response language code or name (e.g. 'te', 'hi', 'en'). Defaults to matching the question language.",
    )


class CompareRequest(BaseModel):
    """Request body for comparing two uploaded financial documents."""

    first_filename: str = Field(..., min_length=1, description="Saved filename of the first document.")
    second_filename: str = Field(..., min_length=1, description="Saved filename of the second document.")


class SessionCreateRequest(BaseModel):
    """Request body for creating a user session record in MongoDB."""

    label: str | None = Field(default=None, max_length=120, description="Optional friendly label for the session.")
    document_filenames: list[str] = Field(default_factory=list, description="Optional list of associated saved filenames.")


class TextLanguageRequest(BaseModel):
    """Request body for detecting the language of arbitrary text."""

    text: str = Field(..., min_length=1, max_length=30000, description="Text to analyze.")


class TranslateRequest(BaseModel):
    """Request body for translating an uploaded document."""

    target_language: str = Field(..., min_length=2, max_length=40, description="Target language code (e.g. 'te', 'hi', 'ta', 'kn', 'ml', 'en').")


class ExplainTermRequest(BaseModel):
    """Request body for explaining a financial term in simple language."""

    term: str = Field(..., min_length=1, max_length=120, description="Financial term to explain.")
    language: str = Field(default="en", max_length=40, description="Preferred explanation language code.")
    context: str | None = Field(default=None, max_length=1500, description="Optional excerpt from the user's document.")


class TTSRequest(BaseModel):
    """Request body for preparing Text-to-Speech segments."""

    language: str | None = Field(default=None, max_length=40, description="Language code for TTS voice selection.")
    translate: bool = Field(default=False, description="Set true to translate document into the target language before preparing TTS.")
    override_text: str | None = Field(default=None, max_length=50000, description="Optional already-translated text to split into TTS segments.")
    override_label: str | None = Field(default=None, max_length=120, description="Optional label for override_text section.")


class TTSSynthesizeRequest(BaseModel):
    """Request body for synthesizing real MP3 speech audio in the selected language."""

    text: str = Field(..., min_length=1, max_length=15000, description="Text to synthesize into speech.")
    language: str = Field(default="en", min_length=2, max_length=40, description="Language code (e.g. 'te', 'hi', 'en').")
    speed: float = Field(default=1.0, ge=0.5, le=2.0, description="Speech playback rate multiplier.")
    voice: str | None = Field(default=None, max_length=80, description="Optional verified voice override for this language.")


class TTSExplanationSegmentsRequest(BaseModel):
    """Request body for turning a structured summary into ordered spoken explanation sections."""

    summary: dict = Field(..., description="Structured summary object returned by POST /summarize/{filename}.")
    language: str = Field(default="en", min_length=2, max_length=40, description="Language code of the summary.")


BUDGET_CATEGORIES = (
    "Housing",
    "Food",
    "Transportation",
    "Education",
    "Healthcare",
    "Utilities",
    "Shopping",
    "Other",
)


class BudgetEntryRequest(BaseModel):
    """Request body for creating a manual or confirmed budget entry."""

    entry_type: Literal["income", "expense", "obligation"] = Field(..., description="Type of financial entry.")
    category: str = Field(default="Other", max_length=60, description="Expense/income category.")
    label: str = Field(..., min_length=1, max_length=160, description="Short description of the item.")
    amount: float = Field(..., ge=0, description="Monthly or one-time amount (>= 0).")
    frequency: Literal["recurring", "one_time", "ambiguous"] = Field(
        default="recurring",
        description="Whether this item recurs monthly, is one-time, or needs user confirmation.",
    )
    source: Literal["extracted", "user_entered", "estimated"] = Field(
        default="user_entered",
        description="Origin of the financial value.",
    )
    currency: str = Field(default="INR", max_length=12, description="Currency code or symbol.")
    document_filename: str | None = Field(default=None, max_length=255, description="Optional source document filename.")
    source_page: str | None = Field(default=None, max_length=60, description="Optional source page reference.")
    notes: str | None = Field(default=None, max_length=400, description="Optional clarification note.")


class BudgetEntryUpdateRequest(BaseModel):
    """Request body for updating or confirming an existing budget entry."""

    category: str | None = Field(default=None, max_length=60)
    label: str | None = Field(default=None, min_length=1, max_length=160)
    amount: float | None = Field(default=None, ge=0)
    frequency: Literal["recurring", "one_time", "ambiguous"] | None = None
    notes: str | None = Field(default=None, max_length=400)


class BudgetPlanTargetsRequest(BaseModel):
    """Request body for saving planned monthly budget category targets."""

    currency: str = Field(default="INR", max_length=12)
    monthly_income_override: float | None = Field(default=None, ge=0)
    savings_target_percent: float | None = Field(default=20.0, ge=0, le=90)
    category_targets: dict[str, float] = Field(
        default_factory=dict,
        description="Planned monthly budget amount per expense category.",
    )


class HealthScoreRequest(BaseModel):
    """Request body for calculating the educational Financial Health Score."""

    monthly_income: float | None = Field(default=None, ge=0, description="Total monthly income if known.")
    monthly_expenses: float | None = Field(default=None, ge=0, description="Total recurring monthly expenses if known.")
    monthly_obligations: float | None = Field(default=None, ge=0, description="Total monthly debt/EMI obligations if known.")
    estimated_savings: float | None = Field(default=None, description="Estimated monthly savings if known.")
    category_totals: dict[str, float] = Field(
        default_factory=dict,
        description="Optional breakdown of recurring monthly expenses by category.",
    )
    recurring_payment_count: int | None = Field(default=None, ge=0)
    has_ambiguous_items: bool = Field(default=False)


class UserRegisterRequest(BaseModel):
    """Request body for new user registration."""

    full_name: str = Field(..., min_length=2, max_length=120, description="User's full name.")
    email: str = Field(..., min_length=5, max_length=254, description="User's email address.")
    password: str = Field(..., min_length=8, max_length=128, description="Password meeting security policy.")
    confirm_password: str = Field(..., min_length=8, max_length=128, description="Must match password.")


class UserLoginRequest(BaseModel):
    """Request body for user login."""

    email: str = Field(..., min_length=5, max_length=254, description="Registered email address.")
    password: str = Field(..., min_length=1, max_length=128, description="User's password.")


class UserPublicResponse(BaseModel):
    """Public user profile returned to the client (never includes password_hash)."""

    user_id: str
    full_name: str
    email: str
    is_active: bool = True
    created_at: str | None = None
    updated_at: str | None = None

