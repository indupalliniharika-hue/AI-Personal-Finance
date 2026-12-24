"""Unit tests for multilingual support, TTS preparation, budget planning,
Financial Health Score, multilingual RAG, dashboard overview, and CORS.
"""

import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import numpy as np
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config
import summarizer
from main import app
from services import auth_service, budget_service, health_score_service, language_service, rag_service
import utils
from tests.test_backend import build_pdf_bytes

client = TestClient(app)

TEST_USER = {
    "user_id": "testuser002",
    "full_name": "Enhancement Tester",
    "email": "enhance@example.com",
    "is_active": True,
}


@pytest.fixture(autouse=True)
def _mock_authenticated_user():
    app.dependency_overrides[auth_service.get_current_user] = lambda: TEST_USER
    try:
        yield
    finally:
        app.dependency_overrides.pop(auth_service.get_current_user, None)


def _mock_groq(content: str) -> MagicMock:
    m = MagicMock()
    m.chat.completions.create.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
    )
    return m


@pytest.fixture
def tracked_uploads():
    names: list[str] = []
    yield names
    for name in names:
        p = utils.get_user_upload_dir(TEST_USER["user_id"], create=False) / name
        if p.exists():
            p.unlink()
        rag_service.delete_vector_index(name, user_id=TEST_USER["user_id"])


def _upload_pdf(tracked: list[str], filename: str, pages: list[str]) -> str:
    resp = client.post(
        "/upload",
        files={"file": (filename, io.BytesIO(build_pdf_bytes(pages)), "application/pdf")},
    )
    assert resp.status_code == 200, resp.text
    saved = resp.json()["saved_filename"]
    tracked.append(saved)
    return saved


# --- 1. Multilingual Language Detection & Registry ---


def test_supported_languages_endpoint():
    r = client.get("/languages")
    assert r.status_code == 200
    codes = {lang["code"] for lang in r.json()["languages"]}
    assert {"en", "te", "hi", "ta", "kn", "ml"}.issubset(codes)


def test_language_detection_indian_english_mixed_and_low_confidence():
    # English
    r_en = client.post("/detect-language", json={"text": "Your monthly loan payment and interest rate are due on the 5th."})
    assert r_en.status_code == 200
    assert r_en.json()["primary_language"] == "en"
    assert r_en.json()["reliable"] is True

    # Telugu
    r_te = client.post("/detect-language", json={"text": "మీ నెలవారీ రుణ వడ్డీ రేటు మరియు చెల్లింపు తేదీ వివరాలు ఇక్కడ ఉన్నాయి."})
    assert r_te.json()["primary_language"] == "te"
    assert r_te.json()["tts_locale"] == "te-IN"
    assert r_te.json()["reliable"] is True

    # Hindi
    r_hi = client.post("/detect-language", json={"text": "आपका मासिक ऋण भुगतान और ब्याज दर विवरण यहाँ है।"})
    assert r_hi.json()["primary_language"] == "hi"
    assert r_hi.json()["tts_locale"] == "hi-IN"

    # Tamil
    r_ta = client.post("/detect-language", json={"text": "உங்கள் மாதாந்திர கடன் வட்டி விகிதம் மற்றும் கட்டண விவரங்கள்."})
    assert r_ta.json()["primary_language"] == "ta"

    # Kannada
    r_kn = client.post("/detect-language", json={"text": "ನಿಮ್ಮ ಮಾಸಿಕ ಸಾಲದ ಬಡ್ಡಿ ದರ ಮತ್ತು ಪಾವತಿ ದಿನಾಂಕ ವಿವರಗಳು."})
    assert r_kn.json()["primary_language"] == "kn"

    # Malayalam
    r_ml = client.post("/detect-language", json={"text": "നിങ്ങളുടെ പ്രതിമാസ വായ്പ പലിശ നിരക്കും പേയ്മെന്റ് തീയതിയും."})
    assert r_ml.json()["primary_language"] == "ml"

    # Mixed English + Telugu
    r_mix = client.post(
        "/detect-language",
        json={"text": "Loan Principal Rs. 500000 interest rate. మీ నెలవారీ వాయిదా చెల్లింపు వివరాలు చాలా ముఖ్యమైనవి."},
    )
    assert r_mix.json()["is_mixed_language"] is True
    detected_codes = {d["code"] for d in r_mix.json()["detected_languages"]}
    assert {"en", "te"}.issubset(detected_codes)

    # Numeric/ambiguous text marked unreliable
    r_num = client.post("/detect-language", json={"text": "123456 789.00"})
    assert r_num.json()["reliable"] is False
    assert r_num.json()["primary_language"] == "unknown"


def test_detect_translate_and_explain_term_endpoints(tracked_uploads, monkeypatch):
    pdf_name = _upload_pdf(
        tracked_uploads,
        "english_loan.pdf",
        ["Personal Loan Agreement\nPrincipal Amount: Rs. 500,000\nInterest Rate: 10.5%"],
    )

    r_det = client.post(f"/detect-language/{pdf_name}")
    assert r_det.status_code == 200
    assert r_det.json()["primary_language"] == "en"
    assert len(r_det.json()["page_languages"]) == 1

    # Unsupported language returns 400
    assert client.post(f"/translate/{pdf_name}", json={"target_language": "xx-invalid"}).status_code == 400

    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_lang_key_123")
    mock_translation = json.dumps({
        "translated_text": "వ్యక్తిగత రుణ ఒప్పందం\nఅసలు మొత్తం: Rs. 500,000\nవడ్డీ రేటు: 10.5%",
        "simplified_explanation": "ఇది Rs. 500,000 వ్యక్తిగత రుణానికి సంబంధించిన ఒప్పందం.",
        "financial_terms": [{"term": "Principal", "explanation": "మీరు అప్పుగా తీసుకున్న అసలు మొత్తం."}],
        "translation_notes": "",
    })
    with patch.object(summarizer, "Groq", return_value=_mock_groq(mock_translation)):
        r_tr = client.post(f"/translate/{pdf_name}", json={"target_language": "te"})
        assert r_tr.status_code == 200
        body = r_tr.json()
        assert body["translation_status"] == "success"
        assert body["target_language"]["code"] == "te"
        # Original text preserved alongside translation
        assert "Rs. 500,000" in body["pages"][0]["original_text"]
        assert "500,000" in body["pages"][0]["translated_text"]

    mock_term = json.dumps({
        "term": "Principal",
        "simple_explanation": "అప్పుగా తీసుకున్న అసలు డబ్బు.",
        "simple_example": "ఉదాహరణ: మీరు Rs. 100,000 అప్పు తీసుకుంటే అదే అసలు.",
        "why_it_matters": "వడ్డీ ఈ మొత్తం ఆధారంగా లెక్కించబడుతుంది.",
    })
    with patch.object(summarizer, "Groq", return_value=_mock_groq(mock_term)):
        r_term = client.post("/explain-term", json={"term": "Principal", "language": "te"})
        assert r_term.status_code == 200
        assert r_term.json()["language"]["code"] == "te"
        assert r_term.json()["simple_example"]


def test_multilingual_summarize_endpoint(tracked_uploads, monkeypatch):
    pdf_name = _upload_pdf(tracked_uploads, "sum_te.pdf", ["Loan Amount: Rs. 300,000\nInterest Rate: 9.5%"])
    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_sum_te_key")
    mock_sum = json.dumps({
        "simple_summary": "ఇది Rs. 300,000 రుణ పత్రం.",
        "financial_terms": [],
        "amounts": ["Rs. 300,000"],
        "interest_rates": ["9.5%"],
        "emi": [],
        "fees": [],
        "penalties": [],
        "payment_dates": [],
        "missing_information": ["EMI వివరాలు పత్రంలో లేవు."],
    })
    with patch.object(summarizer, "Groq", return_value=_mock_groq(mock_sum)):
        r = client.post(f"/summarize/{pdf_name}?language=te")
        assert r.status_code == 200
        assert r.json()["language"]["code"] == "te"
        assert "300,000" in r.json()["summary"]["simple_summary"]


# --- 2. TTS Segment Preparation ---


def test_tts_prepare_original_and_custom_text(tracked_uploads):
    pdf_name = _upload_pdf(
        tracked_uploads,
        "tts_doc.pdf",
        ["Principal Amount is Rs. 500,000. Monthly EMI is Rs. 10,747! Due date is 5th of every month."],
    )
    r_orig = client.post(f"/tts/prepare/{pdf_name}")
    assert r_orig.status_code == 200
    body = r_orig.json()
    assert body["tts_status"] == "success"
    assert body["mode"] == "original"
    assert body["total_segments"] >= 2
    assert body["tts_locale"].startswith("en-")
    assert body["sections"][0]["segments"][0]["start_offset"] == 0

    r_custom = client.post(
        f"/tts/prepare/{pdf_name}",
        json={"language": "te", "override_text": "అసలు మొత్తం Rs. 500,000. వడ్డీ రేటు 10.5%."},
    )
    assert r_custom.status_code == 200
    assert r_custom.json()["tts_locale"] == "te-IN"
    assert r_custom.json()["mode"] == "custom_text"


# --- 3. Multilingual RAG Question Answering ---


def test_multilingual_rag_response_and_not_found(tracked_uploads, monkeypatch):
    doc_name = _upload_pdf(
        tracked_uploads,
        "rag_te.pdf",
        ["Personal Loan Agreement\nMonthly EMI: Rs. 10,747\nLate Fee: Rs. 500"],
    )

    def fake_encode(texts: list[str]) -> np.ndarray:
        return np.asarray(
            [[1.0, 0.0] if ("emi" in t.lower() or "monthly" in t.lower() or "late" in t.lower()) else [0.0, 1.0] for t in texts],
            dtype=np.float32,
        )

    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_mrag_key")
    with patch.object(rag_service, "_encode_texts", side_effect=fake_encode), \
         patch.object(language_service, "translate_query_to_english", return_value=("monthly EMI", True)), \
         patch.object(rag_service, "translate_query_to_english", return_value=("monthly EMI", True)), \
         patch.object(summarizer, "Groq", return_value=_mock_groq("Page 1 ప్రకారం నెలవారీ EMI Rs. 10,747.")):
        r_ok = client.post(
            f"/ask/{doc_name}",
            json={"question": "నా నెలవారీ EMI ఎంత?", "response_language": "te"},
        )
        assert r_ok.status_code == 200
        body = r_ok.json()
        assert body["answer_found"] is True
        assert body["response_language"]["code"] == "te"
        assert "10,747" in body["answer"]

    # Unrelated question returns localized Telugu "not found" message
    with patch.object(rag_service, "_encode_texts", side_effect=fake_encode), \
         patch.object(rag_service, "translate_query_to_english", return_value=("weather in mars", True)):
        r_nf = client.post(
            f"/ask/{doc_name}",
            json={"question": "మంగళ గ్రహంపై వాతావరణం ఎలా ఉంది?", "response_language": "te"},
        )
        assert r_nf.status_code == 200
        assert r_nf.json()["answer_found"] is False
        assert r_nf.json()["response_language"]["code"] == "te"
        assert "కనుగొనబడలేదు" in r_nf.json()["answer"]


# --- 4. Budget Planning Assistant ---


def test_budget_rule_based_extraction_and_analysis(tracked_uploads):
    pdf_name = _upload_pdf(
        tracked_uploads,
        "budget_fixture.pdf",
        [
            "TEST FIXTURE - Monthly Statement\n"
            "Monthly Salary: Rs. 80,000\n"
            "House Rent monthly: Rs. 20,000\n"
            "Electricity Bill monthly: Rs. 2,500\n"
            "Processing Fee one-time: Rs. 1,500\n"
            "Groceries Supermarket: Rs. 8,000\n"
            "Monthly EMI: Rs. 12,000\n"
            "Principal Amount: Rs. 500,000"
        ],
    )
    r_ext = client.post(f"/budget/extract/{pdf_name}?use_ai=false")
    assert r_ext.status_code == 200
    items = r_ext.json()["items"]

    labels = {i["label"].lower(): i for i in items}
    # Principal stock figure must NOT be treated as a monthly expense
    assert not any("principal" in k for k in labels)
    # One-time processing fee must NOT be classified as recurring
    proc = next(i for i in items if "processing" in i["label"].lower())
    assert proc["frequency"] == "one_time"
    # Ambiguous item (groceries without 'monthly') flagged for confirmation
    groc = next(i for i in items if "groceries" in i["label"].lower())
    assert groc["frequency"] == "ambiguous"
    assert groc["category"] == "Food"

    # Analyze budget separating recurring, one-time, and ambiguous
    analysis = budget_service.analyze_budget(
        items
        + [
            {
                "entry_type": "expense",
                "category": "Food",
                "label": "Manual Groceries",
                "amount": 6000,
                "frequency": "recurring",
                "source": "user_entered",
                "currency": "INR",
            }
        ],
        plan={
            "currency": "INR",
            "savings_target_percent": 20.0,
            "category_targets": {"Housing": 18000, "Food": 8000},
        },
    )
    s = analysis["summary"]
    assert s["total_income"] == 80000.0
    assert s["total_obligations"] == 12000.0
    # Recurring expenses = Rent (20k) + Electricity (2.5k) + Manual Groceries (6k) = 28,500
    # One-time fee (1.5k) and ambiguous groceries (8k) are EXCLUDED!
    assert s["total_expenses"] == 28500.0
    assert s["one_time_expenses"] == 1500.0
    assert s["ambiguous_count"] == 1
    assert s["estimated_savings"] == 39500.0
    assert analysis["source_counts"]["user_entered"] == 1
    assert analysis["source_counts"]["extracted"] >= 4
    # Housing is over budget (20k actual vs 18k planned)
    housing_cmp = next(row for row in analysis["planned_vs_actual"] if row["category"] == "Housing")
    assert housing_cmp["status"] == "over_budget"
    assert analysis["suggested_budget"] is not None


def test_budget_categories_and_crud_mocked():
    r_cats = client.get("/budget/categories")
    assert r_cats.status_code == 200
    assert "Housing" in r_cats.json()["categories"]
    assert "Healthcare" in r_cats.json()["categories"]

    fake_entry = {
        "entry_id": "e123",
        "profile_id": "default",
        "entry_type": "expense",
        "category": "Food",
        "label": "Groceries",
        "amount": 5000.0,
        "frequency": "recurring",
        "source": "user_entered",
        "currency": "INR",
    }
    with patch("routers.finance.save_budget_entry", return_value=fake_entry), \
         patch("routers.finance.list_budget_entries", return_value=[fake_entry]), \
         patch("routers.finance.get_budget_plan", return_value=None), \
         patch("routers.finance.update_budget_entry", return_value={**fake_entry, "amount": 5500.0}), \
         patch("routers.finance.delete_budget_entry", return_value=True):
        assert client.post(
            "/budget/entries",
            json={"entry_type": "expense", "category": "Food", "label": "Groceries", "amount": 5000},
        ).status_code == 201
        assert client.get("/budget/entries").json()["count"] == 1
        assert client.put("/budget/entries/e123", json={"amount": 5500}).json()["entry"]["amount"] == 5500.0
        assert client.delete("/budget/entries/e123").json()["status"] == "deleted"


# --- 5. Financial Health Score ---


def test_financial_health_score_full_partial_and_insufficient():
    # Insufficient data -> honest response, no fake score
    r_empty = client.post("/financial-health-score", json={})
    assert r_empty.status_code == 200
    assert r_empty.json()["status"] == "insufficient_data"
    assert r_empty.json()["score"] is None

    # Full data -> high score for healthy ratios
    full = health_score_service.calculate_financial_health_score(
        monthly_income=100000,
        monthly_expenses=45000,
        monthly_obligations=15000,
        category_totals={"Housing": 20000, "Food": 12000, "Utilities": 5000, "Transportation": 8000},
        recurring_payment_count=5,
    )
    assert full["status"] == "calculated"
    assert 80 <= full["score"] <= 100
    assert full["data_completeness_percent"] == 100.0
    assert "not a credit score" in full["disclaimer"].lower()

    # Partial data (missing obligations) -> MUST NOT penalize user!
    partial = health_score_service.calculate_financial_health_score(
        monthly_income=100000,
        monthly_expenses=50000,
        monthly_obligations=None,
        category_totals={"Housing": 20000, "Food": 15000, "Utilities": 15000},
    )
    assert partial["status"] == "calculated"
    assert partial["data_completeness_percent"] == 75.0
    oblig_comp = next(c for c in partial["breakdown"] if c["key"] == "obligations")
    assert oblig_comp["available"] is False
    assert oblig_comp["effective_weight"] == 0.0
    assert partial["score"] >= 80


# --- 6. Dashboard Overview & CORS ---


def test_dashboard_overview_and_cors_headers():
    with patch("routers.finance.list_budget_entries", return_value=[]), \
         patch("routers.finance.get_budget_plan", return_value=None), \
         patch("routers.finance.list_document_records", return_value=[]), \
         patch("routers.finance.list_recent_summaries", return_value=[]):
        r = client.get("/dashboard/overview", headers={"Origin": "http://localhost:5173"})
        assert r.status_code == 200
        body = r.json()
        assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
        assert "budget" in body
        assert "health_score" in body
        assert "recent_documents" in body
        assert "upcoming_deadlines" in body
        assert "document_count" in body


def test_clear_chat_history_endpoint(tracked_uploads):
    pdf_name = _upload_pdf(tracked_uploads, "chat_clear.pdf", ["Loan Amount: Rs. 100,000"])
    with patch("routers.analysis.clear_chat_messages", return_value=3):
        r = client.delete(f"/chat/history/{pdf_name}")
        assert r.status_code == 200
        assert r.json() == {"filename": pdf_name, "status": "cleared", "deleted_count": 3}


# --- 7. Voice Explanation & Neural TTS ---


def test_languages_include_verified_tts_metadata():
    r = client.get("/languages")
    assert r.status_code == 200
    by_code = {lang["code"]: lang for lang in r.json()["languages"]}
    for code in ("en", "te", "hi", "ta", "kn", "ml", "bn", "mr", "gu", "pa", "ur"):
        assert code in by_code
        assert by_code[code]["translation_supported"] is True
        assert by_code[code]["tts_supported"] is True
        assert by_code[code]["tts_voice"]
    # Odia honestly reports tts_supported=False (no edge-tts or gTTS voice available)
    assert by_code["or"]["tts_supported"] is False


def test_tts_synthesize_unsupported_and_mocked_success():
    # Unsupported language returns 400 — NEVER silently falls back to English
    r_odia = client.post("/tts/synthesize", json={"text": "ନମସ୍କାର", "language": "or"})
    assert r_odia.status_code == 400
    assert "unavailable" in r_odia.json()["detail"].lower()

    r_invalid = client.post("/tts/synthesize", json={"text": "Hello", "language": "xx"})
    assert r_invalid.status_code == 400

    # Valid mocked Telugu MP3 synthesis
    with patch(
        "routers.language.synthesize_speech_bytes",
        return_value=(b"ID3fake-mp3-bytes", "edge-tts", "te-IN-ShrutiNeural"),
    ):
        r_ok = client.post(
            "/tts/synthesize",
            json={"text": "మీరు తీసుకున్న అప్పులో ఇంకా ₹50,000 చెల్లించాల్సి ఉంది.", "language": "te", "speed": 1.0},
        )
        assert r_ok.status_code == 200
        assert r_ok.headers["content-type"] == "audio/mpeg"
        assert r_ok.headers["x-tts-engine"] == "edge-tts"
        assert r_ok.headers["x-tts-voice"] == "te-IN-ShrutiNeural"
        assert r_ok.headers["x-tts-language"] == "te"
        assert len(r_ok.content) > 0


def test_tts_explanation_segments_and_long_text_splitting():
    from services import tts_service

    # Long text splits cleanly at sentence boundaries
    long_text = "This is a loan payment sentence. " * 120
    chunks = tts_service.split_text_for_speech(long_text, max_chars=500)
    assert len(chunks) >= 6
    assert all(len(c) <= 500 for c in chunks)

    summary = {
        "simple_summary": "మీరు తీసుకున్న అప్పులో ఇంకా ₹50,000 చెల్లించాల్సి ఉంది.",
        "amounts": ["₹50,000 మిగిలిన అసలు"],
        "interest_rates": ["10.5% వడ్డీ రేటు"],
        "emi": ["₹5,000 నెలవారీ EMI"],
        "fees": [],
        "penalties": [],
        "payment_dates": ["ప్రతి నెల 5వ తేదీ"],
        "financial_terms": [{"term": "EMI", "explanation": "ప్రతి నెల కట్టే స్థిర మొత్తం."}],
        "missing_information": ["ఫీజుల వివరాలు పత్రంలో లేవు."],
    }
    r = client.post("/tts/explanation-segments", json={"summary": summary, "language": "te"})
    assert r.status_code == 200
    body = r.json()
    assert body["tts_supported"] is True
    assert body["tts_voice"] == "te-IN-ShrutiNeural"
    assert body["total_sections"] == 7
    assert body["sections"][0]["title"] == "సులభమైన వివరణ"


def test_summarize_simple_words_style(tracked_uploads, monkeypatch):
    pdf_name = _upload_pdf(tracked_uploads, "simple_en.pdf", ["Outstanding principal balance: Rs. 50,000"])
    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_simple_key")
    mock_sum = json.dumps({
        "simple_summary": "You still need to pay Rs. 50,000 on your loan.",
        "financial_terms": [{"term": "Principal", "explanation": "The money you originally borrowed."}],
        "amounts": ["Rs. 50,000 still left to pay"],
        "interest_rates": [],
        "emi": [],
        "fees": [],
        "penalties": [],
        "payment_dates": [],
        "missing_information": ["Interest rate was not found."],
    })
    with patch.object(summarizer, "Groq", return_value=_mock_groq(mock_sum)):
        r = client.post(f"/summarize/{pdf_name}?language=en&style=simple")
        assert r.status_code == 200
        assert r.json()["explanation_style"] == "simple"
        assert "50,000" in r.json()["summary"]["simple_summary"]

    # Invalid style rejected by FastAPI validation
    assert client.post(f"/summarize/{pdf_name}?style=bogus").status_code == 422
