"""LIVE integration tests for external services and real local ML models.

These tests are intentionally SEPARATED from mocked unit tests in test_backend.py.
Run them explicitly with:
    pytest -m integration -v
Skip them in fast offline runs with:
    pytest -m "not integration" -v

Every test uses fictional test fixtures, cleans up uploaded files, vector indexes,
and MongoDB records created during the test, and never prints secret values.
"""

import io
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config
import extractor
from main import app
from services import database, rag_service
from tests.test_backend import build_pdf_bytes

client = TestClient(app)


def _upload_temp_pdf(tracked: list[str], name: str, pages: list[str]) -> str:
    resp = client.post(
        "/upload",
        files={"file": (name, io.BytesIO(build_pdf_bytes(pages)), "application/pdf")},
    )
    assert resp.status_code == 200, resp.text
    saved = resp.json()["saved_filename"]
    tracked.append(saved)
    return saved


@pytest.fixture
def live_tracked_uploads():
    filenames: list[str] = []
    yield filenames
    for name in filenames:
        try:
            client.delete(f"/documents/{name}")
        except Exception:
            pass
        path = config.UPLOAD_DIR / name
        if path.exists():
            path.unlink()
        rag_service.delete_vector_index(name)


@pytest.mark.integration
def test_live_mongodb_summary_history_and_sessions(live_tracked_uploads):
    if not config.is_mongo_configured():
        pytest.skip("MONGO_URI is not configured in backend/.env")

    status = database.check_database_status()
    assert status["status"] == "connected", f"MongoDB not reachable: {status['message']}"

    pdf_name = _upload_temp_pdf(
        live_tracked_uploads,
        "live_mongo_fixture.pdf",
        ["TEST FIXTURE\nPrincipal Amount: Rs. 200,000\nInterest Rate: 9.5% p.a."],
    )

    # Empty summary history initially
    r_empty = client.get(f"/documents/{pdf_name}/summaries")
    assert r_empty.status_code == 200
    assert r_empty.json()["count"] == 0
    assert r_empty.json()["summaries"] == []

    # Save a real summary record directly and verify retrieval with timestamp
    saved_rec = database.save_summary_record(
        saved_filename=pdf_name,
        model=config.get_groq_model(),
        summary={"simple_summary": "Live integration test fixture summary."},
    )
    assert saved_rec.get("summary_id")
    assert saved_rec.get("created_at")

    r_hist = client.get(f"/documents/{pdf_name}/summaries")
    assert r_hist.status_code == 200
    body = r_hist.json()
    assert body["count"] == 1
    assert body["summaries"][0]["summary_id"] == saved_rec["summary_id"]
    assert body["summaries"][0]["created_at"]

    # Session create & fetch round-trip
    r_create = client.post(
        "/sessions",
        json={"label": "Live Integration Session", "document_filenames": [pdf_name]},
    )
    assert r_create.status_code == 201
    session_id = r_create.json()["session"]["session_id"]

    r_get = client.get(f"/sessions/{session_id}")
    assert r_get.status_code == 200
    assert r_get.json()["session"]["label"] == "Live Integration Session"

    # Cleanup session document explicitly
    mongo_client, db = database._get_database()
    try:
        db["sessions"].delete_one({"session_id": session_id})
    finally:
        mongo_client.close()


@pytest.mark.integration
def test_live_groq_summarize_and_save_history(live_tracked_uploads):
    if not config.is_groq_configured():
        pytest.skip("GROQ_API_KEY is not configured in backend/.env")

    pdf_name = _upload_temp_pdf(
        live_tracked_uploads,
        "live_groq_loan_fixture.pdf",
        [
            "TEST FIXTURE - Personal Loan Offer\n"
            "Principal Amount: Rs. 500,000\n"
            "Interest Rate: 10.5% p.a.\n"
            "EMI Amount: Rs. 10,747\n"
            "Loan Tenure: 60 months\n"
            "Processing Fee: Rs. 0\n"
            "Payment Due Date: 5th of every month"
        ],
    )

    r_sum = client.post(f"/summarize/{pdf_name}")
    assert r_sum.status_code == 200, r_sum.text
    body = r_sum.json()
    assert body["summarization_status"] == "success"
    assert body["model"] == config.get_groq_model()
    assert body["summary"]["simple_summary"]

    if config.is_mongo_configured() and database.check_database_status()["status"] == "connected":
        assert body["database_sync"]["status"] == "saved"
        r_hist = client.get(f"/documents/{pdf_name}/summaries")
        assert r_hist.status_code == 200
        assert r_hist.json()["count"] >= 1


@pytest.mark.integration
def test_live_groq_financial_extraction_and_comparison(live_tracked_uploads):
    if not config.is_groq_configured():
        pytest.skip("GROQ_API_KEY is not configured in backend/.env")

    doc_a = _upload_temp_pdf(
        live_tracked_uploads,
        "live_cmp_a_fixture.pdf",
        [
            "TEST FIXTURE - Loan Offer A\n"
            "Principal Amount: Rs. 400,000\nInterest Rate: 9.2% p.a.\n"
            "EMI Amount: Rs. 8,340\nLoan Tenure: 60 months\nProcessing Fees: Rs. 0\n"
            "Total Payable Amount: Rs. 500,400\nDue Date: 5th of every month"
        ],
    )
    doc_b = _upload_temp_pdf(
        live_tracked_uploads,
        "live_cmp_b_fixture.pdf",
        [
            "TEST FIXTURE - Loan Offer B\n"
            "Principal Amount: Rs. 400,000\nInterest Rate: 10.8% p.a.\n"
            "EMI Amount: Rs. 8,656\nLoan Tenure: 60 months\nProcessing Fees: Rs. 2,500\n"
            "Late Payment Charges: Rs. 500\nDue Date: 10th of every month"
        ],
    )

    r_fin = client.post(f"/financial-info/{doc_a}?use_ai=true")
    assert r_fin.status_code == 200, r_fin.text
    fin_body = r_fin.json()
    assert fin_body["extraction_method"] == "groq_ai"
    assert fin_body["fields"]["processing_fees"]["is_zero"] is True
    assert fin_body["fields"]["insurance_premiums"]["status"] == "not_found"

    r_cmp = client.post("/compare?use_ai=true", json={"first_filename": doc_a, "second_filename": doc_b})
    assert r_cmp.status_code == 200, r_cmp.text
    cmp_body = r_cmp.json()
    assert cmp_body["comparison_method"] == "groq_ai"
    assert cmp_body["field_comparison"]["principal_amount"]["status"] == "same"
    assert cmp_body["field_comparison"]["interest_rate"]["status"] == "different"


@pytest.mark.integration
def test_live_embeddings_faiss_and_rag_qa(live_tracked_uploads):
    if not config.is_groq_configured():
        pytest.skip("GROQ_API_KEY is not configured in backend/.env")

    doc_name = _upload_temp_pdf(
        live_tracked_uploads,
        "live_rag_fixture.pdf",
        [
            "Personal Loan Agreement Summary\nPrincipal Amount: Rs. 350,000\nInterest Rate: 11.0% per annum",
            "Penalty and Late Fees Schedule\nLate payment charge is Rs. 600 if EMI is paid after the 7th of every month.",
        ],
    )

    r_found = client.post(
        f"/ask/{doc_name}",
        json={"question": "What is the late payment charge and after which day does it apply?", "top_k": 3},
    )
    assert r_found.status_code == 200, r_found.text
    body = r_found.json()
    assert body["qa_status"] == "success"
    assert body["answer_found"] is True
    assert "600" in body["answer"]
    assert body["sources"][0]["page"] == 2
    assert body["sources"][0]["filename"] == doc_name

    # Confirm index persisted to disk
    index_dir = rag_service._get_index_dir(doc_name)
    assert (index_dir / "index.faiss").exists()
    assert (index_dir / "chunks.json").exists()

    # Unrelated question must report not found
    r_missing = client.post(
        f"/ask/{doc_name}",
        json={"question": "What is the capital city of Mars?"},
    )
    assert r_missing.status_code == 200, r_missing.text
    assert r_missing.json()["answer_found"] is False


@pytest.mark.integration
def test_live_ocr_requires_tesseract_binary():
    if not extractor.is_tesseract_available():
        pytest.skip("Tesseract OCR binary is not installed on this machine.")

    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (400, 100), color="white")
    draw = ImageDraw.Draw(img)
    draw.text((20, 35), "Amount Due: Rs. 1250", fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    r_up = client.post("/upload", files={"file": ("ocr_live.png", io.BytesIO(buf.getvalue()), "image/png")})
    assert r_up.status_code == 200
    saved = r_up.json()["saved_filename"]
    try:
        r_ext = client.post(f"/extract/{saved}")
        assert r_ext.status_code == 200
        assert "1250" in r_ext.json()["extracted_text"]
    finally:
        client.delete(f"/documents/{saved}")
