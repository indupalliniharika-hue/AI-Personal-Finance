"""Endpoints for AI Budget Planning Assistant, Financial Health Score, and Dashboard Overview."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query

from config import ALLOWED_EXTENSIONS, UPLOAD_DIR
from extractor import (
    EmptyDocumentError,
    ScannedPDFError,
    TesseractUnavailableError,
    extract_document_pages,
)
from models import (
    BUDGET_CATEGORIES,
    BudgetEntryRequest,
    BudgetEntryUpdateRequest,
    BudgetPlanTargetsRequest,
    HealthScoreRequest,
)
from services.budget_service import (
    analyze_budget,
    extract_budget_items_rule_based,
    extract_budget_items_with_ai,
    normalize_category,
)
from services.database import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    delete_budget_entry,
    get_budget_plan,
    list_budget_entries,
    list_document_records,
    list_recent_summaries,
    save_budget_entry,
    upsert_budget_plan,
    update_budget_entry,
)
from services.health_score_service import calculate_financial_health_score
from summarizer import GroqConfigurationError, SummarizationError
from utils import resolve_upload_path

router = APIRouter(tags=["Budget & Health Dashboard"])


def _safe_load_budget_state(profile_id: str) -> tuple[list[dict], dict | None, dict[str, str]]:
    """Load budget entries and plan from MongoDB without crashing if DB is offline."""
    try:
        entries = list_budget_entries(profile_id=profile_id)
        plan = get_budget_plan(profile_id=profile_id)
        return entries, plan, {"status": "connected", "message": "Loaded budget data from MongoDB."}
    except DatabaseConfigurationError as exc:
        return [], None, {"status": "not_configured", "message": str(exc)}
    except DatabaseConnectionError as exc:
        return [], None, {"status": "connection_error", "message": str(exc)}


@router.get("/budget/categories")
def get_budget_categories():
    """Return the supported expense categories for budget planning."""
    return {"categories": list(BUDGET_CATEGORIES)}


@router.post("/budget/extract/{filename}")
def extract_budget_from_document(
    filename: str,
    use_ai: bool = Query(default=True, description="Set false for deterministic regex extraction without Groq."),
):
    """Extract candidate income, expense, and obligation items from an uploaded document."""
    file_path = resolve_upload_path(filename)
    file_type = file_path.suffix.lstrip(".").upper()

    try:
        file_type, pages = extract_document_pages(file_path)
    except ScannedPDFError as exc:
        return {
            "filename": filename,
            "file_type": file_type,
            "extraction_status": "ocr_not_supported",
            "message": str(exc),
            "items": [],
        }
    except EmptyDocumentError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TesseractUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not use_ai:
        result = extract_budget_items_rule_based(pages, document_filename=filename)
        return {"filename": filename, "file_type": file_type, "extraction_status": "success", **result}

    try:
        result = extract_budget_items_with_ai(pages, document_filename=filename)
    except GroqConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SummarizationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return {"filename": filename, "file_type": file_type, "extraction_status": "success", **result}


@router.get("/budget/entries")
def get_budget_entries(profile_id: str = Query(default="default", max_length=64)):
    """List saved budget entries for a profile."""
    entries, _, db_status = _safe_load_budget_state(profile_id)
    if db_status["status"] != "connected":
        raise HTTPException(status_code=503, detail=db_status["message"])
    return {"profile_id": profile_id, "count": len(entries), "entries": entries}


@router.post("/budget/entries", status_code=201)
def create_budget_entry(
    payload: BudgetEntryRequest,
    profile_id: str = Query(default="default", max_length=64),
):
    """Create a manual, confirmed, or extracted budget entry in MongoDB."""
    category = "Income" if payload.entry_type == "income" else normalize_category(payload.category)
    entry_data = {
        "profile_id": profile_id,
        "entry_type": payload.entry_type,
        "category": category,
        "label": payload.label.strip(),
        "amount": round(float(payload.amount), 2),
        "frequency": payload.frequency,
        "source": payload.source,
        "currency": payload.currency.strip() or "INR",
        "document_filename": payload.document_filename,
        "source_page": payload.source_page,
        "notes": payload.notes or "",
    }
    try:
        saved = save_budget_entry(entry_data)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"status": "created", "entry": saved}


@router.put("/budget/entries/{entry_id}")
def edit_budget_entry(entry_id: str, payload: BudgetEntryUpdateRequest):
    """Update or confirm an existing budget entry."""
    updates = payload.model_dump(exclude_none=True)
    if "category" in updates:
        updates["category"] = updates["category"].strip()
    if "label" in updates:
        updates["label"] = updates["label"].strip()
    if not updates:
        raise HTTPException(status_code=400, detail="No update fields provided.")
    try:
        updated = update_budget_entry(entry_id.strip(), updates)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Budget entry not found.")
    return {"status": "updated", "entry": updated}


@router.delete("/budget/entries/{entry_id}")
def remove_budget_entry(entry_id: str):
    """Delete a budget entry by ID."""
    try:
        deleted = delete_budget_entry(entry_id.strip())
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Budget entry not found.")
    return {"status": "deleted", "entry_id": entry_id}


@router.get("/budget/plan")
def fetch_budget_plan(profile_id: str = Query(default="default", max_length=64)):
    """Fetch planned monthly budget category targets."""
    _, plan, db_status = _safe_load_budget_state(profile_id)
    if db_status["status"] != "connected":
        raise HTTPException(status_code=503, detail=db_status["message"])
    return {"profile_id": profile_id, "plan": plan}


@router.put("/budget/plan")
def save_budget_plan(
    payload: BudgetPlanTargetsRequest,
    profile_id: str = Query(default="default", max_length=64),
):
    """Save planned monthly budget category targets and optional savings target."""
    clean_targets = {
        normalize_category(k): round(max(0.0, float(v)), 2)
        for k, v in payload.category_targets.items()
    }
    plan_data = {
        "currency": payload.currency.strip() or "INR",
        "monthly_income_override": payload.monthly_income_override,
        "savings_target_percent": payload.savings_target_percent,
        "category_targets": clean_targets,
    }
    try:
        saved = upsert_budget_plan(profile_id, plan_data)
    except (DatabaseConfigurationError, DatabaseConnectionError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"status": "saved", "plan": saved}


@router.get("/budget/overview")
def get_budget_overview(profile_id: str = Query(default="default", max_length=64)):
    """Return calculated budget overview, category breakdown, planned-vs-actual, and guidance."""
    entries, plan, db_status = _safe_load_budget_state(profile_id)
    analysis = analyze_budget(entries, plan)
    return {
        "profile_id": profile_id,
        "database_status": db_status,
        "entries": entries,
        "plan": plan,
        **analysis,
    }


@router.post("/financial-health-score")
def compute_health_score(payload: HealthScoreRequest):
    """Calculate the educational Financial Health Score from explicit request values."""
    return calculate_financial_health_score(
        monthly_income=payload.monthly_income,
        monthly_expenses=payload.monthly_expenses,
        monthly_obligations=payload.monthly_obligations,
        estimated_savings=payload.estimated_savings,
        category_totals=payload.category_totals,
        recurring_payment_count=payload.recurring_payment_count,
        has_ambiguous_items=payload.has_ambiguous_items,
    )


@router.get("/financial-health-score")
def get_health_score_from_budget(profile_id: str = Query(default="default", max_length=64)):
    """Calculate the educational Financial Health Score from saved MongoDB budget data."""
    entries, plan, db_status = _safe_load_budget_state(profile_id)
    analysis = analyze_budget(entries, plan)
    summary = analysis["summary"]
    cat_map = {item["category"]: item["amount"] for item in analysis["category_breakdown"]}
    score_data = calculate_financial_health_score(
        monthly_income=summary["total_income"],
        monthly_expenses=summary["total_expenses"],
        monthly_obligations=summary["total_obligations"],
        estimated_savings=summary["estimated_savings"],
        category_totals=cat_map,
        recurring_payment_count=summary["recurring_payment_count"],
        has_ambiguous_items=summary["ambiguous_count"] > 0,
    )
    return {
        "profile_id": profile_id,
        "currency": analysis["currency"],
        "database_status": db_status,
        **score_data,
    }


@router.get("/dashboard/overview")
def get_dashboard_overview(profile_id: str = Query(default="default", max_length=64)):
    """Aggregate real budget, health score, and recent document analysis for the dashboard."""
    entries, plan, db_status = _safe_load_budget_state(profile_id)
    budget_analysis = analyze_budget(entries, plan)
    summary = budget_analysis["summary"]
    cat_map = {item["category"]: item["amount"] for item in budget_analysis["category_breakdown"]}

    health_score = calculate_financial_health_score(
        monthly_income=summary["total_income"],
        monthly_expenses=summary["total_expenses"],
        monthly_obligations=summary["total_obligations"],
        estimated_savings=summary["estimated_savings"],
        category_totals=cat_map,
        recurring_payment_count=summary["recurring_payment_count"],
        has_ambiguous_items=summary["ambiguous_count"] > 0,
    )

    db_docs_by_name: dict[str, dict] = {}
    recent_summaries: list[dict] = []
    if db_status["status"] == "connected":
        try:
            for rec in list_document_records():
                name = rec.get("saved_filename")
                if isinstance(name, str):
                    db_docs_by_name[name] = rec
            recent_summaries = list_recent_summaries(limit=6)
        except (DatabaseConfigurationError, DatabaseConnectionError):
            pass

    local_docs: list[dict] = []
    for entry in sorted(UPLOAD_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not entry.is_file() or entry.suffix.lower() not in ALLOWED_EXTENSIONS:
            continue
        stat = entry.stat()
        meta = db_docs_by_name.get(entry.name, {})
        local_docs.append(
            {
                "saved_filename": entry.name,
                "original_filename": meta.get("original_filename", entry.name),
                "file_type": entry.suffix.lstrip(".").upper(),
                "file_size_bytes": stat.st_size,
                "uploaded_at": meta.get(
                    "uploaded_at",
                    datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
                ),
                "processing_status": meta.get("processing_status", "uploaded"),
            }
        )

    return {
        "profile_id": profile_id,
        "database_status": db_status,
        "currency": budget_analysis["currency"],
        "document_count": len(local_docs),
        "recent_documents": local_docs[:6],
        "recent_summaries": recent_summaries,
        "budget": budget_analysis,
        "health_score": health_score,
    }
