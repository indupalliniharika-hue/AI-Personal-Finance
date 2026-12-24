"""Transparent, explainable educational Financial Health Score calculator.

IMPORTANT:
- This is an educational financial overview, NOT a credit score, loan eligibility check,
  or professional financial assessment.
- Missing data is NEVER penalized: available components are dynamically re-weighted
  and clearly reported.
"""

from typing import Any

DISCLAIMER = (
    "Educational Overview Only: This score is NOT a credit score, loan eligibility assessment, "
    "or professional financial advice. Missing information is excluded rather than penalized."
)


def _score_savings_rate(savings_rate_pct: float) -> tuple[float, str, str]:
    if savings_rate_pct >= 25:
        return 100.0, "positive", f"Strong estimated savings rate ({savings_rate_pct:.1f}% of monthly income)."
    if savings_rate_pct >= 15:
        return 82.0, "positive", f"Healthy estimated savings rate ({savings_rate_pct:.1f}% of monthly income)."
    if savings_rate_pct >= 5:
        return 60.0, "attention", f"Modest estimated savings rate ({savings_rate_pct:.1f}%). Building a slightly larger buffer could help."
    if savings_rate_pct >= 0:
        return 40.0, "attention", f"Thin monthly margin ({savings_rate_pct:.1f}% saved). Unexpected costs may be harder to absorb."
    return 15.0, "attention", f"Negative estimated savings ({savings_rate_pct:.1f}%): recorded outflow exceeds income."


def _score_cash_flow(income: float, outflow: float) -> tuple[float, str, str]:
    diff = income - outflow
    if income <= 0:
        if outflow == 0:
            return 50.0, "neutral", "Both recorded income and outflow are zero."
        return 15.0, "attention", "Recorded monthly outflow exists without positive monthly income."
    ratio = outflow / income
    if ratio <= 0.70:
        return 95.0, "positive", f"Positive monthly cash flow surplus ({diff:,.2f}). Outflow uses {ratio * 100:.1f}% of income."
    if ratio <= 0.85:
        return 78.0, "positive", f"Positive cash flow ({diff:,.2f}). Outflow uses {ratio * 100:.1f}% of income."
    if ratio <= 1.00:
        return 55.0, "attention", f"Tight cash flow: outflow uses {ratio * 100:.1f}% of monthly income."
    return 20.0, "attention", f"Monthly shortfall of {abs(diff):,.2f}: outflow is {ratio * 100:.1f}% of income."


def _score_obligation_ratio(obligations: float, income: float) -> tuple[float, str, str]:
    ratio_pct = (obligations / income) * 100.0
    if obligations == 0:
        return 100.0, "positive", "No recurring debt/EMI obligations recorded (0.0% of income)."
    if ratio_pct <= 20:
        return 90.0, "positive", f"Manageable recurring obligations ({ratio_pct:.1f}% of monthly income)."
    if ratio_pct <= 35:
        return 70.0, "neutral", f"Moderate recurring obligations ({ratio_pct:.1f}% of monthly income)."
    if ratio_pct <= 50:
        return 45.0, "attention", f"Elevated recurring obligations ({ratio_pct:.1f}% of monthly income)."
    return 20.0, "attention", f"High recurring obligations ({ratio_pct:.1f}% of monthly income) limit flexibility."


def _score_spending_concentration(category_totals: dict[str, float]) -> tuple[float, str, str]:
    positive_cats = {k: float(v) for k, v in category_totals.items() if float(v) > 0}
    total = sum(positive_cats.values())
    if total <= 0:
        return 0.0, "missing", ""
    top_cat, top_val = max(positive_cats.items(), key=lambda pair: pair[1])
    share = (top_val / total) * 100.0
    if len(positive_cats) == 1:
        return 70.0, "neutral", f"Only one expense category ({top_cat}) is currently recorded; add other categories for a fuller picture."
    if share <= 45:
        return 90.0, "positive", f"Balanced spending across {len(positive_cats)} categories (largest: {top_cat} at {share:.1f}%)."
    if share <= 65:
        return 70.0, "neutral", f"{top_cat} accounts for {share:.1f}% of recorded monthly spending."
    return 45.0, "attention", f"Spending is heavily concentrated in {top_cat} ({share:.1f}% of recorded monthly spending)."


def calculate_financial_health_score(
    *,
    monthly_income: float | None = None,
    monthly_expenses: float | None = None,
    monthly_obligations: float | None = None,
    estimated_savings: float | None = None,
    category_totals: dict[str, float] | None = None,
    recurring_payment_count: int | None = None,
    has_ambiguous_items: bool = False,
) -> dict[str, Any]:
    """Calculate a transparent 0-100 educational Financial Health Score.

    Dynamically re-weights ONLY the components with available data so missing
    fields never penalize the user.
    """
    income = float(monthly_income) if monthly_income is not None else None
    expenses = float(monthly_expenses) if monthly_expenses is not None else None
    obligations = float(monthly_obligations) if monthly_obligations is not None else None
    cats = category_totals or {}

    total_outflow: float | None = None
    if expenses is not None or obligations is not None:
        total_outflow = round((expenses or 0.0) + (obligations or 0.0), 2)

    computed_savings: float | None = None
    if estimated_savings is not None:
        computed_savings = round(float(estimated_savings), 2)
    elif income is not None and total_outflow is not None:
        computed_savings = round(income - total_outflow, 2)

    savings_rate_pct: float | None = None
    if income is not None and income > 0 and computed_savings is not None:
        savings_rate_pct = round((computed_savings / income) * 100.0, 1)

    obligation_ratio_pct: float | None = None
    if income is not None and income > 0 and obligations is not None:
        obligation_ratio_pct = round((obligations / income) * 100.0, 1)

    # Define candidate components with transparent base weights (total = 100)
    components: list[dict[str, Any]] = []
    positive_indicators: list[str] = []
    attention_areas: list[str] = []
    suggestions: list[str] = []
    missing_inputs: list[str] = []

    if savings_rate_pct is not None:
        raw_score, sentiment, note = _score_savings_rate(savings_rate_pct)
        components.append(
            {
                "key": "savings_ratio",
                "label": "Savings-to-Income Ratio",
                "base_weight": 35,
                "available": True,
                "raw_score": raw_score,
                "metric_display": f"{savings_rate_pct:.1f}%",
                "explanation": note,
            }
        )
        (positive_indicators if sentiment == "positive" else attention_areas).append(note)
    else:
        missing_inputs.append("Savings-to-income ratio (requires monthly income and expenses)")
        components.append(
            {
                "key": "savings_ratio",
                "label": "Savings-to-Income Ratio",
                "base_weight": 35,
                "available": False,
                "raw_score": None,
                "metric_display": "Not available",
                "explanation": "Excluded because monthly income or expenses are not yet recorded.",
            }
        )

    if income is not None and total_outflow is not None:
        raw_score, sentiment, note = _score_cash_flow(income, total_outflow)
        components.append(
            {
                "key": "cash_flow",
                "label": "Monthly Cash Flow",
                "base_weight": 25,
                "available": True,
                "raw_score": raw_score,
                "metric_display": f"{income - total_outflow:,.2f}",
                "explanation": note,
            }
        )
        if sentiment == "positive":
            positive_indicators.append(note)
        elif sentiment == "attention":
            attention_areas.append(note)
    else:
        missing_inputs.append("Monthly cash flow (requires monthly income and outflow)")
        components.append(
            {
                "key": "cash_flow",
                "label": "Monthly Cash Flow",
                "base_weight": 25,
                "available": False,
                "raw_score": None,
                "metric_display": "Not available",
                "explanation": "Excluded because income or outflow data is missing.",
            }
        )

    if income is not None and income > 0 and obligations is not None:
        raw_score, sentiment, note = _score_obligation_ratio(obligations, income)
        components.append(
            {
                "key": "obligations",
                "label": "Obligations-to-Income Ratio",
                "base_weight": 25,
                "available": True,
                "raw_score": raw_score,
                "metric_display": f"{obligation_ratio_pct:.1f}%",
                "explanation": note,
            }
        )
        if sentiment == "positive":
            positive_indicators.append(note)
        elif sentiment == "attention":
            attention_areas.append(note)
    else:
        missing_inputs.append("Financial obligations ratio (requires monthly income and EMI/obligation amounts)")
        components.append(
            {
                "key": "obligations",
                "label": "Obligations-to-Income Ratio",
                "base_weight": 25,
                "available": False,
                "raw_score": None,
                "metric_display": "Not available",
                "explanation": "Excluded because obligations or income are not yet recorded (not penalized).",
            }
        )

    positive_cat_total = sum(float(v) for v in cats.values() if float(v) > 0)
    if positive_cat_total > 0:
        raw_score, sentiment, note = _score_spending_concentration(cats)
        components.append(
            {
                "key": "spending_pattern",
                "label": "Spending Balance",
                "base_weight": 15,
                "available": True,
                "raw_score": raw_score,
                "metric_display": f"{sum(1 for v in cats.values() if float(v) > 0)} categories",
                "explanation": note,
            }
        )
        if sentiment == "positive":
            positive_indicators.append(note)
        elif sentiment == "attention":
            attention_areas.append(note)
    else:
        missing_inputs.append("Expense category breakdown")
        components.append(
            {
                "key": "spending_pattern",
                "label": "Spending Balance",
                "base_weight": 15,
                "available": False,
                "raw_score": None,
                "metric_display": "Not available",
                "explanation": "Excluded because categorized monthly expenses are not yet recorded.",
            }
        )

    available_components = [c for c in components if c["available"]]
    available_weight_sum = sum(c["base_weight"] for c in available_components)

    # Require at least income + outflow OR >= 2 components totaling >= 40 base weight for a meaningful score
    if not available_components or available_weight_sum < 40:
        return {
            "status": "insufficient_data",
            "score": None,
            "rating": "Insufficient Data",
            "data_completeness_percent": round((available_weight_sum / 100.0) * 100.0, 1) if available_weight_sum else 0.0,
            "disclaimer": DISCLAIMER,
            "methodology": (
                "Each available indicator (Savings Ratio 35%, Cash Flow 25%, Obligations 25%, "
                "Spending Balance 15%) is scored 0-100. Missing indicators are excluded and never penalized."
            ),
            "message": (
                "Not enough financial data is available to calculate a meaningful overview score yet. "
                "Add or extract at least your monthly income and recurring monthly expenses."
            ),
            "metrics": {
                "monthly_income": income,
                "monthly_expenses": expenses,
                "monthly_obligations": obligations,
                "total_monthly_outflow": total_outflow,
                "estimated_savings": computed_savings,
                "savings_rate_percent": savings_rate_pct,
                "obligation_ratio_percent": obligation_ratio_pct,
                "recurring_payment_count": recurring_payment_count,
            },
            "breakdown": components,
            "positive_indicators": positive_indicators,
            "attention_areas": attention_areas,
            "missing_inputs": missing_inputs,
            "suggestions": [
                "Upload a salary slip, bank statement, or loan document and extract items into the Budget Planner.",
                "Or enter your monthly income and key recurring expenses manually to unlock your overview score.",
            ],
        }

    # Re-weight available components proportionally to total 100%
    weighted_sum = 0.0
    for c in components:
        if c["available"]:
            eff_weight = (c["base_weight"] / available_weight_sum) * 100.0
            contribution = (float(c["raw_score"]) / 100.0) * eff_weight
            c["effective_weight"] = round(eff_weight, 1)
            c["points_earned"] = round(contribution, 1)
            weighted_sum += contribution
        else:
            c["effective_weight"] = 0.0
            c["points_earned"] = 0.0

    final_score = int(round(max(0.0, min(100.0, weighted_sum))))
    if final_score >= 80:
        rating = "Strong Overview"
    elif final_score >= 60:
        rating = "Steady Overview"
    elif final_score >= 40:
        rating = "Needs Organization"
    else:
        rating = "Needs Attention"

    # Build practical educational suggestions
    if has_ambiguous_items:
        suggestions.append("Confirm any ambiguous budget items so your recurring monthly totals are accurate.")
    if savings_rate_pct is not None and savings_rate_pct < 15:
        suggestions.append("Try tracking flexible categories (Shopping, Food, Other) for one month to identify easy savings room.")
    if obligation_ratio_pct is not None and obligation_ratio_pct > 35:
        suggestions.append("Keep a clear calendar of EMI and payment due dates so high fixed obligations never trigger late fees.")
    if missing_inputs:
        suggestions.append("Add remaining missing fields (not currently penalized) to make this educational overview more complete.")
    if not suggestions:
        suggestions.append("Keep reviewing uploaded statements monthly to ensure recorded income, bills, and goals stay aligned.")

    return {
        "status": "calculated",
        "score": final_score,
        "rating": rating,
        "data_completeness_percent": round(float(available_weight_sum), 1),
        "disclaimer": DISCLAIMER,
        "methodology": (
            "Weighted average of available indicators only (base weights: Savings Ratio 35%, "
            "Cash Flow 25%, Obligations 25%, Spending Balance 15%). Missing indicators are "
            "re-weighted out and NEVER penalized."
        ),
        "message": (
            f"Educational overview score computed using {len(available_components)} of {len(components)} "
            f"available indicators ({available_weight_sum}% base data coverage)."
        ),
        "metrics": {
            "monthly_income": income,
            "monthly_expenses": expenses,
            "monthly_obligations": obligations,
            "total_monthly_outflow": total_outflow,
            "estimated_savings": computed_savings,
            "savings_rate_percent": savings_rate_pct,
            "obligation_ratio_percent": obligation_ratio_pct,
            "recurring_payment_count": recurring_payment_count,
        },
        "breakdown": components,
        "positive_indicators": positive_indicators,
        "attention_areas": attention_areas,
        "missing_inputs": missing_inputs,
        "suggestions": suggestions,
    }
