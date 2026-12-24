"""Comprehensive pytest suite for the AI Personal Finance Document Explainer backend.

Note on test scope:
- File upload, PDF/DOCX extraction, validation, security, chunking, FAISS indexing,
  rule-based financial extraction, rule-based comparison, and PDF report generation
  are tested with REAL local logic and fictional documents.
- Groq API calls, SentenceTransformer embeddings, Tesseract OCR hits, and MongoDB
  CRUD success paths use unittest.mock so tests run deterministically without
  external credentials. Mocked tests do NOT prove live external service connectivity.
"""

import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import docx
import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient
from groq import AuthenticationError, NotFoundError, RateLimitError
from PIL import Image
from pypdf import PdfReader, PdfWriter
from pymongo.errors import ConnectionFailure

# Ensure backend/ is importable regardless of pytest working directory
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config
import extractor
import summarizer
from main import app
from services import auth_service, database, rag_service
import utils

client = TestClient(app)

TEST_USER = {
    "user_id": "testuser001",
    "full_name": "Test User",
    "email": "test@example.com",
    "is_active": True,
}


@pytest.fixture(autouse=True)
def _mock_authenticated_user():
    """Run existing feature tests as an isolated authenticated user (real auth is tested in test_auth_and_isolation.py)."""
    app.dependency_overrides[auth_service.get_current_user] = lambda: TEST_USER
    try:
        yield
    finally:
        app.dependency_overrides.pop(auth_service.get_current_user, None)


def build_pdf_bytes(page_texts: list[str]) -> bytes:
    """Create a valid multi-page PDF 1.4 with selectable text for testing."""
    objects: list[bytes] = []
    # 1: Catalog, 2: Pages, 3: Font
    page_obj_nums = [4 + i * 2 for i in range(len(page_texts))]
    kids = " ".join(f"{n} 0 R" for n in page_obj_nums)
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {len(page_texts)} >>\nendobj\n".encode())
    objects.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")

    for i, text in enumerate(page_texts):
        page_num = 4 + i * 2
        content_num = page_num + 1
        lines = text.splitlines() or [""]
        cmd_parts = ["BT /F1 11 Tf 50 740 Td 14 TL"]
        for line_idx, line in enumerate(lines):
            escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            if line_idx == 0:
                cmd_parts.append(f"({escaped}) Tj")
            else:
                cmd_parts.append(f"T* ({escaped}) Tj")
        cmd_parts.append("ET")
        stream = "\n".join(cmd_parts).encode("latin-1", errors="replace")
        objects.append(
            (
                f"{page_num} 0 obj\n"
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_num} 0 R >>\nendobj\n"
            ).encode()
        )
        objects.append(
            f"{content_num} 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode()
            + stream
            + b"\nendstream\nendobj\n"
        )

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)
    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode())
    pdf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode()
    )
    return bytes(pdf)


def build_blank_pdf_bytes() -> bytes:
    buf = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.write(buf)
    return buf.getvalue()


def build_scanned_pdf_bytes(num_pages: int = 1, text_page_first: bool = False) -> bytes:
    """Create a realistic PDF containing embedded raster image(s) with no text on scanned pages."""
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas as rl_canvas

    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(300, 200))

    if text_page_first:
        c.setFont("Helvetica", 12)
        c.drawString(20, 150, "Page 1 Selectable Text: Principal Amount: Rs. 250,000")
        c.showPage()

    for page_idx in range(num_pages):
        img = Image.new("RGB", (200, 80), color="white")
        img_buf = io.BytesIO()
        img.save(img_buf, format="PNG")
        img_buf.seek(0)
        c.drawImage(ImageReader(img_buf), 20, 60, width=200, height=80)
        c.showPage()

    c.save()
    return buf.getvalue()


def build_encrypted_pdf_bytes() -> bytes:
    buf = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("secret123")
    writer.write(buf)
    return buf.getvalue()


def build_docx_bytes(paragraphs: list[str], table_rows: list[list[str]] | None = None) -> bytes:
    d = docx.Document()
    for p in paragraphs:
        d.add_paragraph(p)
    if table_rows:
        t = d.add_table(rows=len(table_rows), cols=len(table_rows[0]))
        for r_idx, row in enumerate(table_rows):
            for c_idx, val in enumerate(row):
                t.cell(r_idx, c_idx).text = val
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def build_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (120, 40), color="white").save(buf, format="PNG")
    return buf.getvalue()


def mock_groq_completion(content: str) -> MagicMock:
    mock_client = MagicMock()
    mock_client.chat.completions.create.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
    )
    return mock_client


@pytest.fixture
def tracked_uploads():
    """Track files uploaded during a test and remove them (plus vector indexes) afterward."""
    filenames: list[str] = []
    yield filenames
    for name in filenames:
        path = utils.get_user_upload_dir(TEST_USER["user_id"], create=False) / name
        if path.exists():
            path.unlink()
        rag_service.delete_vector_index(name, user_id=TEST_USER["user_id"])


def upload_helper(tracked: list[str], filename: str, content: bytes, content_type: str) -> str:
    resp = client.post("/upload", files={"file": (filename, io.BytesIO(content), content_type)})
    assert resp.status_code == 200, resp.text
    saved_name = resp.json()["saved_filename"]
    tracked.append(saved_name)
    return saved_name


# --- 1. Health & Config ---


def test_root_and_health_endpoints():
    r_root = client.get("/")
    assert r_root.status_code == 200
    assert r_root.json() == "AI Personal Finance Document Explainer is running"

    r_health = client.get("/health")
    assert r_health.status_code == 200
    body = r_health.json()
    assert body["status"] == "ok"
    assert "groq_configured" in body["services"]
    assert "tesseract_available" in body["services"]
    assert "mongodb" in body["services"]


def test_env_path_resolution_independent_of_cwd(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    assert config.ENV_PATH == BACKEND_DIR / ".env"
    assert config.UPLOAD_DIR == BACKEND_DIR / "uploads"
    assert config.UPLOAD_DIR.exists()


# --- 2. Upload & Document Management ---


def test_upload_all_supported_types_and_unique_names(tracked_uploads):
    samples = [
        ("loan.pdf", build_pdf_bytes(["Sample PDF"]), "application/pdf"),
        ("loan.pdf", build_pdf_bytes(["Sample PDF 2"]), "application/pdf"),
        ("plan.docx", build_docx_bytes(["Sample DOCX"]), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("receipt.jpg", build_png_bytes(), "image/jpeg"),
        ("bill.JPEG", build_png_bytes(), "image/jpeg"),
        ("chart.png", build_png_bytes(), "image/png"),
    ]
    saved_names = [upload_helper(tracked_uploads, n, b, ct) for n, b, ct in samples]
    assert len(set(saved_names)) == len(samples)


def test_upload_validation_errors():
    r_bad = client.post("/upload", files={"file": ("notes.txt", io.BytesIO(b"hello"), "text/plain")})
    assert r_bad.status_code == 400

    r_empty = client.post("/upload", files={"file": ("empty.pdf", io.BytesIO(b""), "application/pdf")})
    assert r_empty.status_code == 400

    oversized = b"x" * (config.MAX_FILE_SIZE_BYTES + 1)
    r_big = client.post("/upload", files={"file": ("big.pdf", io.BytesIO(oversized), "application/pdf")})
    assert r_big.status_code == 413


def test_multiple_upload_and_document_crud(tracked_uploads):
    pdf_bytes = build_pdf_bytes(["Loan Amount: Rs. 500000"])
    resp = client.post(
        "/upload/multiple",
        files=[
            ("files", ("doc1.pdf", io.BytesIO(pdf_bytes), "application/pdf")),
            ("files", ("bad.txt", io.BytesIO(b"not allowed"), "text/plain")),
        ],
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["upload_status"] == "partial_success"
    assert body["succeeded"] == 1
    assert body["failed"] == 1
    saved_name = body["results"][0]["saved_filename"]
    tracked_uploads.append(saved_name)

    r_list = client.get("/documents")
    assert r_list.status_code == 200
    assert any(d["saved_filename"] == saved_name for d in r_list.json()["documents"])

    r_detail = client.get(f"/documents/{saved_name}")
    assert r_detail.status_code == 200
    assert r_detail.json()["saved_filename"] == saved_name
    assert r_detail.json()["file_type"] == "PDF"

    r_del = client.delete(f"/documents/{saved_name}")
    assert r_del.status_code == 200
    assert r_del.json()["delete_status"] == "success"
    assert not (utils.get_user_upload_dir(TEST_USER["user_id"], create=False) / saved_name).exists()

    # Confirm deleted file returns 404
    assert client.get(f"/documents/{saved_name}").status_code == 404


def test_security_invalid_filenames_and_traversal():
    for endpoint in ("/extract/", "/summarize/", "/documents/", "/financial-info/", "/report/"):
        method = client.get if endpoint in ("/documents/", "/report/") else client.post
        assert method(f"{endpoint}..%5Cmain.py").status_code in (400, 404)
        assert method(f"{endpoint}missing.pdf").status_code == 404
        assert method(f"{endpoint}notes.txt").status_code == 400


# --- 3. Extraction (PDF, DOCX, Image OCR) ---


def test_pdf_extraction_multipage_scanned_corrupt_encrypted(tracked_uploads):
    # Multi-page fictional loan PDF
    pdf_name = upload_helper(
        tracked_uploads,
        "loan_terms.pdf",
        build_pdf_bytes([
            "Personal Loan Agreement\nPrincipal Amount: Rs. 500,000\nInterest Rate: 10.5% p.a.",
            "Repayment Schedule\nEMI Amount: Rs. 10,747\nDue Date: 5th of every month",
        ]),
        "application/pdf",
    )
    r_ok = client.post(f"/extract/{pdf_name}")
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["extraction_status"] == "success"
    assert len(body["pages"]) == 2
    assert body["pages"][0]["label"] == "Page 1"
    assert "Principal Amount" in body["extracted_text"]
    assert "EMI Amount" in body["extracted_text"]

    # Truly blank PDF (no selectable text and no embedded images)
    blank_name = upload_helper(tracked_uploads, "blank.pdf", build_blank_pdf_bytes(), "application/pdf")
    r_blank = client.post(f"/extract/{blank_name}")
    assert r_blank.status_code == 422

    # Scanned PDF (embedded image, no selectable text) when Tesseract is unavailable
    scan_name = upload_helper(tracked_uploads, "scanned.pdf", build_scanned_pdf_bytes(), "application/pdf")
    with patch.object(extractor, "is_tesseract_available", return_value=False):
        r_scan = client.post(f"/extract/{scan_name}")
        assert r_scan.status_code == 200
        assert r_scan.json()["extraction_status"] == "ocr_not_supported"
        assert "tesseract" in r_scan.json()["message"].lower()
        assert "tesseract_cmd" in r_scan.json()["message"].lower()

    # Corrupted PDF
    bad_name = upload_helper(tracked_uploads, "corrupt.pdf", b"not a valid pdf", "application/pdf")
    assert client.post(f"/extract/{bad_name}").status_code == 400

    # Encrypted PDF
    enc_name = upload_helper(tracked_uploads, "enc.pdf", build_encrypted_pdf_bytes(), "application/pdf")
    assert client.post(f"/extract/{enc_name}").status_code == 400


def test_scanned_and_mixed_pdf_ocr_fallback_mocked(tracked_uploads):
    # Pure scanned 2-page PDF
    scan_name = upload_helper(tracked_uploads, "scan_2p.pdf", build_scanned_pdf_bytes(num_pages=2), "application/pdf")
    with patch.object(extractor, "is_tesseract_available", return_value=True), \
         patch.object(
             extractor.pytesseract,
             "image_to_string",
             side_effect=["Principal Amount: Rs. 150,000", "EMI Amount: Rs. 5,200"],
         ):
        r_ok = client.post(f"/extract/{scan_name}")
        assert r_ok.status_code == 200
        pages = r_ok.json()["pages"]
        assert len(pages) == 2
        assert pages[0]["page"] == 1
        assert pages[0]["label"] == "Page 1 (OCR)"
        assert pages[0]["ocr_used"] is True
        assert "150,000" in pages[0]["text"]
        assert pages[1]["page"] == 2
        assert pages[1]["label"] == "Page 2 (OCR)"
        assert "5,200" in pages[1]["text"]

    # Mixed PDF: Page 1 selectable text + Page 2 scanned image
    mixed_name = upload_helper(
        tracked_uploads,
        "mixed.pdf",
        build_scanned_pdf_bytes(num_pages=1, text_page_first=True),
        "application/pdf",
    )
    with patch.object(extractor, "is_tesseract_available", return_value=True), \
         patch.object(extractor.pytesseract, "image_to_string", return_value="Late Payment Charges: Rs. 400"):
        r_mixed = client.post(f"/extract/{mixed_name}")
        assert r_mixed.status_code == 200
        pages = r_mixed.json()["pages"]
        assert len(pages) == 2
        assert pages[0]["label"] == "Page 1"
        assert pages[0]["ocr_used"] is False
        assert pages[1]["label"] == "Page 2 (OCR)"
        assert pages[1]["ocr_used"] is True
        assert "400" in pages[1]["text"]


def test_docx_and_empty_docx_extraction(tracked_uploads):
    docx_name = upload_helper(
        tracked_uploads,
        "policy.docx",
        build_docx_bytes(
            ["Insurance Policy Summary", "Annual Premium: Rs. 18,500"],
            [["Coverage", "Amount"], ["Health Cover", "Rs. 500,000"]],
        ),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    r_ok = client.post(f"/extract/{docx_name}")
    assert r_ok.status_code == 200
    assert "Annual Premium" in r_ok.json()["extracted_text"]
    assert "Health Cover | Rs. 500,000" in r_ok.json()["extracted_text"]

    empty_name = upload_helper(
        tracked_uploads,
        "empty.docx",
        build_docx_bytes([]),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert client.post(f"/extract/{empty_name}").status_code == 422


def test_image_ocr_missing_and_mocked_tesseract(tracked_uploads):
    img_name = upload_helper(tracked_uploads, "receipt.png", build_png_bytes(), "image/png")

    # Simulate missing Tesseract
    with patch.object(extractor.pytesseract, "image_to_string", side_effect=extractor.pytesseract.TesseractNotFoundError):
        r_missing = client.post(f"/extract/{img_name}")
        assert r_missing.status_code == 503
        assert "tesseract" in r_missing.json()["detail"].lower()

    # Simulate working Tesseract OCR
    with patch.object(extractor.pytesseract, "image_to_string", return_value="Total Bill: Rs. 1,250\nDue Date: 15 Jan 2027"):
        r_ok = client.post(f"/extract/{img_name}")
        assert r_ok.status_code == 200
        assert "Total Bill: Rs. 1,250" in r_ok.json()["extracted_text"]


def test_existing_uploaded_pdf_preserved_if_present():
    existing = config.UPLOAD_DIR / "329d3f575c36415dbc84ad44f181a1cf.pdf"
    if not existing.exists():
        pytest.skip("Pre-existing sample PDF not present.")
    # Legacy unowned PDF remains intact and readable on disk
    file_type, pages = extractor.extract_document_pages(existing)
    assert file_type == "PDF"
    assert len("\n".join(p["text"] for p in pages)) > 100
    # Newly authenticated user CANNOT access legacy unowned file via API
    resp = client.post(f"/extract/{existing.name}")
    assert resp.status_code == 404


# --- 4. Summarization & Groq Error Handling ---


def test_summarize_missing_key_and_truncation(tracked_uploads, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "your_groq_api_key_here")
    pdf_name = upload_helper(tracked_uploads, "summary.pdf", build_pdf_bytes(["Loan Amount: Rs. 100,000"]), "application/pdf")

    r_missing = client.post(f"/summarize/{pdf_name}")
    assert r_missing.status_code == 503
    assert "your_groq_api_key_here" not in r_missing.text

    long_text = "Monthly EMI is Rs. 10,000. " * 900
    shortened, was_truncated = summarizer.truncate_document_text(long_text)
    assert was_truncated is True
    assert len(shortened) <= summarizer.MAX_INPUT_CHARS


def test_summarize_mocked_success_and_groq_errors(tracked_uploads, monkeypatch):
    fake_secret = "gsk_mock_secret_do_not_leak_98765"
    monkeypatch.setenv("GROQ_API_KEY", fake_secret)
    pdf_name = upload_helper(
        tracked_uploads,
        "loan.pdf",
        build_pdf_bytes(["Principal Amount: Rs. 500,000\nInterest Rate: 10.5%\nEMI: Rs. 10,747"]),
        "application/pdf",
    )

    mock_json = json.dumps({
        "simple_summary": "A personal loan with a fixed monthly EMI.",
        "financial_terms": [{"term": "EMI", "explanation": "Fixed monthly loan payment."}],
        "amounts": ["Principal: Rs. 500,000"],
        "interest_rates": ["10.5%"],
        "emi": ["Rs. 10,747"],
        "fees": [],
        "penalties": [],
        "payment_dates": [],
        "missing_information": [],
    })
    with patch.object(summarizer, "Groq", return_value=mock_groq_completion(mock_json)):
        r_ok = client.post(f"/summarize/{pdf_name}")
        assert r_ok.status_code == 200
        assert fake_secret not in r_ok.text
        data = r_ok.json()
        assert data["summary"]["interest_rates"] == ["10.5%"]
        assert data["summary"]["emi"] == ["Rs. 10,747"]
        assert any("fee" in m.lower() for m in data["summary"]["missing_information"])

    dummy_request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")

    # Authentication error
    bad_auth_client = MagicMock()
    bad_auth_client.chat.completions.create.side_effect = AuthenticationError(
        "invalid key", response=httpx.Response(401, request=dummy_request), body=None
    )
    with patch.object(summarizer, "Groq", return_value=bad_auth_client):
        r_auth = client.post(f"/summarize/{pdf_name}")
        assert r_auth.status_code == 502
        assert fake_secret not in r_auth.text

    # Invalid / unsupported model error
    bad_model_client = MagicMock()
    bad_model_client.chat.completions.create.side_effect = NotFoundError(
        "model not found", response=httpx.Response(404, request=dummy_request), body=None
    )
    with patch.object(summarizer, "Groq", return_value=bad_model_client):
        r_model = client.post(f"/summarize/{pdf_name}")
        assert r_model.status_code == 502
        assert "model" in r_model.json()["detail"].lower()

    # Rate limit error
    rate_client = MagicMock()
    rate_client.chat.completions.create.side_effect = RateLimitError(
        "rate limit", response=httpx.Response(429, request=dummy_request), body=None
    )
    with patch.object(summarizer, "Groq", return_value=rate_client):
        assert client.post(f"/summarize/{pdf_name}").status_code == 429


# --- 5. Financial Information Extraction ---


def test_financial_info_rule_based_and_ai_modes(tracked_uploads, monkeypatch):
    pdf_name = upload_helper(
        tracked_uploads,
        "fictional_loan.pdf",
        build_pdf_bytes([
            "Principal Amount: Rs. 500,000\nInterest Rate: 10.5% p.a.\nAPR: 11.2%\n"
            "EMI Amount: Rs. 10,747\nLoan Tenure: 60 months\nOutstanding Balance: Rs. 420,000\n"
            "Processing Fees: Rs. 0\nLate Payment Charges: Rs. 500\n"
            "Due Date: 5th of every month\nTotal Payable Amount: Rs. 644,820"
        ]),
        "application/pdf",
    )

    r_rule = client.post(f"/financial-info/{pdf_name}?use_ai=false")
    assert r_rule.status_code == 200
    body = r_rule.json()
    fields = body["fields"]
    assert fields["principal_amount"]["value"] == "Rs. 500,000"
    assert fields["interest_rate"]["value"] == "10.5% p.a."
    assert fields["apr"]["value"] == "11.2%"
    assert fields["emi_amount"]["value"] == "Rs. 10,747"
    assert fields["loan_tenure"]["value"] == "60 months"
    assert fields["outstanding_balance"]["value"] == "Rs. 420,000"
    assert fields["processing_fees"]["value"] == "Rs. 0"
    assert fields["processing_fees"]["is_zero"] is True
    assert fields["processing_fees"]["status"] == "zero"
    assert fields["late_payment_charges"]["value"] == "Rs. 500"
    assert fields["due_dates"]["value"] == "5th of every month"
    assert fields["total_payable_amount"]["value"] == "Rs. 644,820"
    assert fields["insurance_premiums"]["value"] == "Not found"
    assert fields["insurance_premiums"]["status"] == "not_found"
    assert fields["insurance_premiums"]["is_zero"] is False
    assert fields["renewal_dates"]["value"] == "Not found"
    assert "processing_fees" in body["zero_fields"]
    assert "processing_fees" not in body["missing_fields"]
    assert "insurance_premiums" in body["missing_fields"]

    # Credit card fixture with explicit 0% APR and Nil late fee
    cc_name = upload_helper(
        tracked_uploads,
        "fictional_credit_card_fixture.pdf",
        build_pdf_bytes([
            "TEST FIXTURE - Sample Credit Card Statement\n"
            "APR: 0%\nLate Payment Charges: Nil\nOutstanding Balance: $1,250.50\n"
            "Total Amount Due: $1,250.50\nPayment Due Date: 20 Jan 2027"
        ]),
        "application/pdf",
    )
    r_cc = client.post(f"/financial-info/{cc_name}?use_ai=false")
    assert r_cc.status_code == 200
    cc_fields = r_cc.json()["fields"]
    assert cc_fields["apr"]["value"] == "0%"
    assert cc_fields["apr"]["is_zero"] is True
    assert cc_fields["late_payment_charges"]["value"] == "Nil"
    assert cc_fields["late_payment_charges"]["is_zero"] is True
    assert cc_fields["outstanding_balance"]["value"] == "$1,250.50"
    assert cc_fields["total_payable_amount"]["value"] == "$1,250.50"
    assert cc_fields["due_dates"]["value"] == "20 Jan 2027"

    monkeypatch.setenv("GROQ_API_KEY", "your_groq_api_key_here")
    assert client.post(f"/financial-info/{pdf_name}").status_code == 503


# --- 6. RAG Question Answering (Real FAISS + Mocked Embeddings & Groq) ---


def test_faiss_persistence_dedup_and_error_handling(tracked_uploads):
    pdf_name = upload_helper(
        tracked_uploads,
        "persist.pdf",
        build_pdf_bytes(["Page one loan principal Rs. 500,000.", "Page two renewal date 15 Mar 2027."]),
        "application/pdf",
    )
    pages = [
        {"page": 1, "label": "Page 1", "text": "Page one loan principal Rs. 500,000."},
        {"page": 2, "label": "Page 2", "text": "Page two renewal date 15 Mar 2027."},
    ]

    encode_calls = {"count": 0}

    def counting_encode(texts: list[str]) -> np.ndarray:
        encode_calls["count"] += 1
        return np.asarray([[1.0, 0.0] if "principal" in t else [0.0, 1.0] for t in texts], dtype=np.float32)

    with patch.object(rag_service, "_encode_texts", side_effect=counting_encode):
        idx1, chunks1 = rag_service.build_or_load_index(pdf_name, pages, source_mtime=100.0)
        assert idx1.ntotal == 2
        assert chunks1[0]["filename"] == pdf_name
        assert chunks1[0]["page"] == 1
        assert chunks1[1]["page"] == 2
        assert encode_calls["count"] == 1

        # Re-processing same content with a different mtime MUST reload from disk without re-embedding
        idx2, chunks2 = rag_service.build_or_load_index(pdf_name, pages, source_mtime=999.0)
        assert idx2.ntotal == 2
        assert encode_calls["count"] == 1
        assert chunks2[1]["filename"] == pdf_name

        # Changed content MUST rebuild index
        changed_pages = [{"page": 1, "label": "Page 1", "text": "Updated principal Rs. 750,000."}]
        idx3, chunks3 = rag_service.build_or_load_index(pdf_name, changed_pages, source_mtime=1000.0)
        assert idx3.ntotal == 1
        assert encode_calls["count"] == 2

    # Empty pages error
    with pytest.raises(rag_service.RAGServiceError) as exc_info:
        rag_service.build_or_load_index(pdf_name, [{"page": 1, "label": "Page 1", "text": "   "}], source_mtime=1.0)
    assert exc_info.value.status_code == 422

    # Embedding failure error
    broken_model = MagicMock()
    broken_model.encode.side_effect = RuntimeError("embedding boom")
    with patch.object(rag_service, "_load_embedding_model", return_value=broken_model):
        with pytest.raises(rag_service.RAGServiceError) as emb_exc:
            rag_service._encode_texts(["hello"])
        assert emb_exc.value.status_code == 503


def test_rag_multi_document_qa(tracked_uploads, monkeypatch):
    doc1 = upload_helper(
        tracked_uploads,
        "loan_doc.pdf",
        build_pdf_bytes(["Personal Loan Principal Amount: Rs. 500,000"]),
        "application/pdf",
    )
    doc2 = upload_helper(
        tracked_uploads,
        "policy_doc.pdf",
        build_pdf_bytes(["Insurance Policy Annual Premium: Rs. 18,000"]),
        "application/pdf",
    )

    def fake_encode(texts: list[str]) -> np.ndarray:
        vecs = []
        for t in texts:
            tl = t.lower()
            if "premium" in tl or "insurance" in tl:
                vecs.append([0.0, 1.0])
            else:
                vecs.append([1.0, 0.0])
        return np.asarray(vecs, dtype=np.float32)

    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_multi_key_123")
    with patch.object(rag_service, "_encode_texts", side_effect=fake_encode), \
         patch.object(
             summarizer,
             "Groq",
             return_value=mock_groq_completion(f"From {doc2} Page 1, the annual premium is Rs. 18,000."),
         ):
        r_multi = client.post(
            f"/ask/{doc1}",
            json={
                "question": "What is the annual insurance premium?",
                "top_k": 4,
                "additional_filenames": [doc2],
            },
        )
        assert r_multi.status_code == 200
        body = r_multi.json()
        assert body["qa_status"] == "success"
        assert body["answer_found"] is True
        assert body["searched_documents"] == [doc1, doc2]
        assert body["sources"][0]["filename"] == doc2
        assert body["sources"][0]["page"] == 1


def test_rag_chunking_and_qa_present_and_absent(tracked_uploads, monkeypatch):
    pages = [
        {"page": 1, "label": "Page 1", "text": "Principal Amount is Rs. 500,000. Interest Rate is 10.5% per annum. " * 20},
        {"page": 2, "label": "Page 2", "text": "Late payment fee is Rs. 500 after the 5th of every month."},
    ]
    chunks = rag_service.chunk_pages(pages, chunk_size=300, overlap=60)
    assert len(chunks) >= 3
    assert chunks[0]["label"] == "Page 1"
    assert chunks[-1]["label"] == "Page 2"

    pdf_name = upload_helper(
        tracked_uploads,
        "rag_loan.pdf",
        build_pdf_bytes([
            "Loan Summary\nPrincipal Amount: Rs. 500,000\nInterest Rate: 10.5% p.a.",
            "Fees and Penalties\nLate Payment Charge: Rs. 500 if paid after due date.",
        ]),
        "application/pdf",
    )

    def fake_encode(texts: list[str]) -> np.ndarray:
        vecs = []
        for t in texts:
            tl = t.lower()
            if "late" in tl or "fee" in tl or "penalt" in tl:
                vecs.append([0.0, 1.0, 0.0])
            elif "interest" in tl or "principal" in tl or "loan" in tl:
                vecs.append([1.0, 0.0, 0.0])
            else:
                vecs.append([0.0, 0.0, 1.0])
        return np.asarray(vecs, dtype=np.float32)

    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_rag_key_123")
    with patch.object(rag_service, "_encode_texts", side_effect=fake_encode), \
         patch.object(
             summarizer,
             "Groq",
             return_value=mock_groq_completion("According to Page 2, the late payment charge is Rs. 500."),
         ):
        r_found = client.post(f"/ask/{pdf_name}", json={"question": "What is the late payment fee?"})
        assert r_found.status_code == 200
        body = r_found.json()
        assert body["qa_status"] == "success"
        assert body["answer_found"] is True
        assert "Page 2" in body["answer"]
        assert body["sources"][0]["label"] == "Page 2"

        # Question unrelated to document (cosine similarity 0.0 < MIN_RELEVANCE_SCORE)
        r_absent = client.post(f"/ask/{pdf_name}", json={"question": "What is the weather in Tokyo?"})
        assert r_absent.status_code == 200
        assert r_absent.json()["answer_found"] is False
        assert "not found" in r_absent.json()["answer"].lower()

    # Verify deleting the document cleans up the user-scoped FAISS index directory
    index_dir = rag_service._get_index_dir(pdf_name, user_id=TEST_USER["user_id"])
    assert index_dir.exists()
    r_del = client.delete(f"/documents/{pdf_name}")
    assert r_del.status_code == 200
    assert r_del.json()["vector_index_deleted"] is True
    assert not index_dir.exists()
    tracked_uploads.remove(pdf_name)


# --- 7. Document Comparison ---


def test_compare_documents(tracked_uploads, monkeypatch):
    doc_a = upload_helper(
        tracked_uploads,
        "loan_a.pdf",
        build_pdf_bytes(["Principal Amount: Rs. 500,000\nInterest Rate: 10.5%\nEMI: Rs. 10,747\nProcessing Fees: Rs. 2,500"]),
        "application/pdf",
    )
    doc_b = upload_helper(
        tracked_uploads,
        "loan_b.pdf",
        build_pdf_bytes(["Principal Amount: Rs. 500,000\nInterest Rate: 11.2%\nEMI: Rs. 10,925"]),
        "application/pdf",
    )

    # Same document rejected
    assert client.post("/compare", json={"first_filename": doc_a, "second_filename": doc_a}).status_code == 400

    # Rule-based comparison
    r_cmp = client.post("/compare?use_ai=false", json={"first_filename": doc_a, "second_filename": doc_b})
    assert r_cmp.status_code == 200
    body = r_cmp.json()
    fields = body["field_comparison"]
    assert fields["principal_amount"]["status"] == "same"
    assert fields["principal_amount"]["document_a_source"] == "Page 1"
    assert fields["principal_amount"]["document_b_source"] == "Page 1"
    assert fields["interest_rate"]["status"] == "different"
    assert fields["processing_fees"]["status"] == "only_in_first"
    assert fields["processing_fees"]["document_a_source"] == "Page 1"
    assert fields["processing_fees"]["document_b_source"] == ""
    assert fields["insurance_premiums"]["status"] == "not_found_in_both"
    assert any(x["field"] == "principal_amount" for x in body["common_fields"])
    assert any(x["field"] == "interest_rate" for x in body["differences"])
    assert any(x["field"] == "processing_fees" for x in body["only_in_first"])
    assert any(x["field"] == "insurance_premiums" for x in body["missing_in_both"])

    # AI comparison requires Groq key
    monkeypatch.setenv("GROQ_API_KEY", "your_groq_api_key_here")
    assert client.post("/compare", json={"first_filename": doc_a, "second_filename": doc_b}).status_code == 503


# --- 8. PDF Report Generation ---


def test_pdf_report_generation(tracked_uploads, monkeypatch):
    pdf_name = upload_helper(
        tracked_uploads,
        "report_source.pdf",
        build_pdf_bytes([
            "Personal Loan Agreement\nPrincipal Amount: Rs. 300,000\nInterest Rate: 9.8%\n"
            "Processing Fees: Rs. 0\nLate Payment Charges: Rs. 500\nDue Date: 10th of every month\n"
            "Total Payable Amount: Rs. 360,000"
        ]),
        "application/pdf",
    )

    r_pdf = client.get(f"/report/{pdf_name}?use_ai=false")
    assert r_pdf.status_code == 200
    assert r_pdf.headers["content-type"] == "application/pdf"
    assert r_pdf.content.startswith(b"%PDF-")

    reader = PdfReader(io.BytesIO(r_pdf.content))
    assert len(reader.pages) >= 1
    extracted = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "AI-Powered Personal Finance Document Explainer" in extracted
    assert "Rs. 300,000" in extracted
    assert "9.8%" in extracted
    assert "Rs. 0" in extracted
    assert "explicit zero" in extracted.lower()
    assert "Rs. 360,000" in extracted
    assert "Important Observations" in extracted
    assert "Not found" in extracted

    # Test ReportLab multi-page wrapping & XML escaping with long text and special characters
    from services.report_service import generate_document_report_pdf

    long_summary = ("Clause <A & B> states interest applies on balance ₹500,000 with euro €100 fee. " * 60)
    multi_pdf = generate_document_report_pdf(
        document_name="long_fixture.pdf",
        file_type="PDF",
        simple_summary=long_summary,
        financial_fields={
            "processing_fees": {"value": "Rs. 0", "source": "Page 1", "is_zero": True, "status": "zero"}
        },
        fees_and_charges=[f"Fee item #{i}: Rs. {i * 100} <condition & rule>" for i in range(1, 35)],
        payment_deadlines=["Due Date: 5th of every month"],
        missing_information=["APR: Not found"],
        source_pages=["Page 1", "Page 2"],
        summary_source="Unit Test",
        important_observations=["Long document observation verifying multi-page flow."],
    )
    multi_reader = PdfReader(io.BytesIO(multi_pdf))
    assert len(multi_reader.pages) >= 2
    assert "Page 2 of" in (multi_reader.pages[1].extract_text() or "")

    monkeypatch.setenv("GROQ_API_KEY", "your_groq_api_key_here")
    assert client.get(f"/report/{pdf_name}?use_ai=true").status_code == 503


# --- 9. MongoDB Unavailable & Mocked CRUD ---


def test_mongodb_unconfigured_and_unavailable(tracked_uploads, monkeypatch):
    pdf_name = upload_helper(tracked_uploads, "mongo_test.pdf", build_pdf_bytes(["Sample"]), "application/pdf")

    monkeypatch.setenv("MONGO_URI", "your_mongodb_uri_here")
    assert client.post("/sessions", json={"label": "Test"}).status_code == 503
    assert client.get(f"/documents/{pdf_name}/summaries").status_code == 503

    # Simulate connection failure without leaking credentials
    monkeypatch.setenv("MONGO_URI", "mongodb://secret_user:secret_pass@127.0.0.1:27099/test")
    with patch.object(database, "MongoClient", side_effect=ConnectionFailure("auth failed secret_pass")):
        r_fail = client.post("/sessions", json={"label": "Test"})
        assert r_fail.status_code == 503
        assert "secret_pass" not in r_fail.text
        assert "secret_user" not in r_fail.text


def test_mongodb_mocked_sessions_and_summaries(tracked_uploads):
    pdf_name = upload_helper(tracked_uploads, "history.pdf", build_pdf_bytes(["Sample"]), "application/pdf")

    fake_session = {
        "session_id": "abc123def456",
        "label": "My Budget Session",
        "document_filenames": [pdf_name],
        "created_at": "2026-12-23T09:00:00+00:00",
        "updated_at": "2026-12-23T09:00:00+00:00",
    }
    with patch("routers.sessions.create_session", return_value=fake_session), \
         patch("routers.sessions.get_session", return_value=fake_session), \
         patch("routers.documents.get_summary_history", return_value=[{"summary_id": "s1", "model": "llama-3.3-70b-versatile"}]):
        r_create = client.post("/sessions", json={"label": "My Budget Session", "document_filenames": [pdf_name]})
        assert r_create.status_code == 201
        assert r_create.json()["session"]["session_id"] == "abc123def456"

        r_get = client.get("/sessions/abc123def456")
        assert r_get.status_code == 200
        assert r_get.json()["session"]["label"] == "My Budget Session"

        r_hist = client.get(f"/documents/{pdf_name}/summaries")
        assert r_hist.status_code == 200
        assert r_hist.json()["count"] == 1

    # Document with no summary history returns empty list cleanly
    with patch("routers.documents.get_summary_history", return_value=[]):
        r_empty = client.get(f"/documents/{pdf_name}/summaries")
        assert r_empty.status_code == 200
        assert r_empty.json() == {"saved_filename": pdf_name, "count": 0, "summaries": []}
