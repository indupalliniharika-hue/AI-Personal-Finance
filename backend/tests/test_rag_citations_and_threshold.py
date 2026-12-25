"""Regression tests for RAG original_filename citations, calibrated threshold, and cross-document isolation."""

import io
import json
import shutil
from unittest.mock import MagicMock, patch

import numpy as np
import pytest
from fastapi.testclient import TestClient

import summarizer
import utils
from main import app
from services import auth_service, rag_service
from tests.test_backend import build_pdf_bytes, mock_groq_completion

TEST_USER = {
    "user_id": "ragtestuser01",
    "full_name": "RAG Test User",
    "email": "rag@example.com",
    "is_active": True,
}


@pytest.fixture(autouse=True)
def _override_user_and_cleanup():
    app.dependency_overrides[auth_service.get_current_user] = lambda: TEST_USER
    yield
    app.dependency_overrides.clear()
    udir = utils.get_user_upload_dir(TEST_USER["user_id"], create=False)
    if udir.exists():
        shutil.rmtree(udir, ignore_errors=True)
    import config

    vdir = config.VECTOR_STORE_DIR / "users" / TEST_USER["user_id"]
    if vdir.exists():
        shutil.rmtree(vdir, ignore_errors=True)


def _upload_sample_bill(client: TestClient, original_name: str, pages: list[str]) -> str:
    resp = client.post(
        "/upload",
        files={"file": (original_name, io.BytesIO(build_pdf_bytes(pages)), "application/pdf")},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["saved_filename"]


def test_original_filename_preserved_in_faiss_api_and_prompt(monkeypatch):
    client = TestClient(app)
    orig_name = "02_sample_credit_card_bill.pdf"
    saved_name = _upload_sample_bill(
        client,
        orig_name,
        [
            "Sample Credit Card Bill\nTotal Amount Due: Rs. 24,850\nPayment Due Date: 21 Dec 2026\nLate Payment Fee: Rs. 750",
            "Transactions Summary\nGroceries: Rs. 4,200\nFuel: Rs. 2,500",
        ],
    )

    # Encode vectors in 3D so the credit card question hits exact 0.1671 cosine similarity on Page 1
    # (between new MIN_RELEVANCE_SCORE 0.12 and old 0.20) and 0.0 on Page 2
    def fake_encode(texts: list[str]) -> np.ndarray:
        vecs = []
        for t in texts:
            if "credit card" in t.lower() and "due" in t.lower() and "sample" in t.lower():
                vecs.append([1.0, 0.0, 0.0])
            elif "groceries" in t.lower():
                vecs.append([0.0, 0.0, 1.0])
            else:
                vecs.append([0.1671, float(np.sqrt(1.0 - 0.1671 ** 2)), 0.0])
        return np.asarray(vecs, dtype=np.float32)

    captured_prompts: list[str] = []

    def fake_call_groq(system_prompt, user_prompt, **kwargs):
        captured_prompts.append(user_prompt)
        return f"From {orig_name}, Page 1, the Total Amount Due is Rs. 24,850.", "openai/gpt-oss-20b"

    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_key")
    with patch("routers.analysis.get_document_record", return_value={"saved_filename": saved_name, "original_filename": orig_name}), \
         patch.object(rag_service, "_encode_texts", side_effect=fake_encode), \
         patch.object(rag_service, "call_groq_text", side_effect=fake_call_groq):
        resp = client.post(
            f"/ask/{saved_name}",
            json={"question": "What is my bill total and due date?", "top_k": 2},
        )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["answer_found"] is True
    assert body["original_filename"] == orig_name
    assert body["filename"] == saved_name
    assert body["sources"][0]["filename"] == saved_name
    assert body["sources"][0]["original_filename"] == orig_name
    assert body["sources"][0]["page"] == 1
    assert body["sources"][0]["label"] == "Page 1"
    assert 0.16 <= body["sources"][0]["score"] <= 0.17

    # Prompt sent to Groq must cite the original uploaded filename, NOT the UUID
    assert captured_prompts
    assert orig_name in captured_prompts[0]
    assert saved_name not in captured_prompts[0]

    # Persisted FAISS chunks.json must store original_filename metadata
    chunks_file = rag_service._get_index_dir(saved_name, user_id=TEST_USER["user_id"]) / "chunks.json"
    meta = json.loads(chunks_file.read_text(encoding="utf-8"))
    assert meta["saved_filename"] == saved_name
    assert meta["original_filename"] == orig_name
    assert all(c["original_filename"] == orig_name for c in meta["chunks"])


def test_legacy_chunks_json_backfills_original_filename_without_reembedding():
    pages = [{"page": 1, "label": "Page 1", "text": "Total Amount Due: Rs. 12,000. Due Date: 15 Jan 2027."}]
    saved_name = "legacy123456.pdf"
    orig_name = "02_sample_credit_card_bill.pdf"

    encode_calls = {"count": 0}

    def fake_encode(texts: list[str]) -> np.ndarray:
        encode_calls["count"] += 1
        return np.asarray([[1.0, 0.0] for _ in texts], dtype=np.float32)

    with patch.object(rag_service, "_encode_texts", side_effect=fake_encode):
        rag_service.build_or_load_index(saved_name, pages, source_mtime=1.0, user_id=TEST_USER["user_id"])
        assert encode_calls["count"] == 1

        # Simulate old chunks.json created before original_filename was persisted
        chunks_file = rag_service._get_index_dir(saved_name, user_id=TEST_USER["user_id"]) / "chunks.json"
        meta = json.loads(chunks_file.read_text(encoding="utf-8"))
        meta.pop("original_filename", None)
        for c in meta["chunks"]:
            c.pop("original_filename", None)
        chunks_file.write_text(json.dumps(meta), encoding="utf-8")

        _, loaded = rag_service.build_or_load_index(
            saved_name,
            pages,
            source_mtime=1.0,
            user_id=TEST_USER["user_id"],
            original_filename=orig_name,
        )
        assert encode_calls["count"] == 1  # NO re-embedding!
        assert loaded[0]["original_filename"] == orig_name


def test_low_score_below_threshold_still_blocked_and_grounded_not_found(monkeypatch):
    client = TestClient(app)
    saved_name = _upload_sample_bill(
        client,
        "02_sample_credit_card_bill.pdf",
        ["Credit Card Statement: Total Due Rs. 5,000"],
    )

    # 1. Score 0.05 (< 0.12) blocked locally without calling Groq
    def encode_low(texts: list[str]) -> np.ndarray:
        if "credit card" in texts[0].lower():
            return np.asarray([[1.0, 0.0]], dtype=np.float32)
        return np.asarray([[0.05, float(np.sqrt(1.0 - 0.05 ** 2))]], dtype=np.float32)

    with patch.object(rag_service, "_encode_texts", side_effect=encode_low), \
         patch.object(rag_service, "call_groq_text") as mock_groq:
        r_low = client.post(f"/ask/{saved_name}", json={"question": "What is the weather in Tokyo?"})
        assert r_low.status_code == 200
        assert r_low.json()["answer_found"] is False
        mock_groq.assert_not_called()

    # 2. Score 0.1671 reaches Groq, and if fact is absent, LLM's not-found still sets answer_found=False
    def encode_mid(texts: list[str]) -> np.ndarray:
        if "credit card" in texts[0].lower():
            return np.asarray([[1.0, 0.0]], dtype=np.float32)
        return np.asarray([[0.1671, float(np.sqrt(1.0 - 0.1671 ** 2))]], dtype=np.float32)

    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_key")
    with patch.object(rag_service, "_encode_texts", side_effect=encode_mid), \
         patch.object(
             summarizer,
             "Groq",
             return_value=mock_groq_completion("This information was not found in the uploaded document."),
         ):
        r_absent = client.post(f"/ask/{saved_name}", json={"question": "What is my car insurance number?"})
        assert r_absent.status_code == 200
        assert r_absent.json()["answer_found"] is False
        assert "not found" in r_absent.json()["answer"].lower()


def test_cross_document_isolation_and_mismatched_cache_rebuild():
    doc_a = "doc_a_bill.pdf"
    doc_b = "doc_b_loan.pdf"
    pages_a = [{"page": 1, "label": "Page 1", "text": "Credit Card Total Due Rs. 24,850"}]
    pages_b = [{"page": 1, "label": "Page 1", "text": "Home Loan Principal Rs. 4,500,000"}]

    def fake_encode(texts: list[str]) -> np.ndarray:
        return np.asarray([[1.0, 0.0] if "credit" in t.lower() else [0.0, 1.0] for t in texts], dtype=np.float32)

    with patch.object(rag_service, "_encode_texts", side_effect=fake_encode):
        rag_service.build_or_load_index(doc_b, pages_b, source_mtime=1.0, user_id=TEST_USER["user_id"], original_filename="loan.pdf")
        hits_a = rag_service.retrieve_relevant_chunks(
            doc_a,
            pages_a,
            source_mtime=1.0,
            question="credit card due",
            user_id=TEST_USER["user_id"],
            original_filename="02_sample_credit_card_bill.pdf",
        )
        assert len(hits_a) == 1
        assert hits_a[0]["filename"] == doc_a
        assert hits_a[0]["original_filename"] == "02_sample_credit_card_bill.pdf"
        assert "24,850" in hits_a[0]["text"]
        assert "4,500,000" not in hits_a[0]["text"]

        # Corrupt cached chunks.json with a wrong saved_filename -> must rebuild cleanly
        chunks_file = rag_service._get_index_dir(doc_a, user_id=TEST_USER["user_id"]) / "chunks.json"
        corrupted = json.loads(chunks_file.read_text(encoding="utf-8"))
        corrupted["saved_filename"] = doc_b
        chunks_file.write_text(json.dumps(corrupted), encoding="utf-8")

        _, rebuilt = rag_service.build_or_load_index(
            doc_a,
            pages_a,
            source_mtime=1.0,
            user_id=TEST_USER["user_id"],
            original_filename="02_sample_credit_card_bill.pdf",
        )
        assert rebuilt[0]["filename"] == doc_a
        assert "24,850" in rebuilt[0]["text"]


def test_chat_ask_and_history_override_stale_uuid_original_filename(monkeypatch):
    client = TestClient(app)
    orig_name = "02_sample_credit_card_bill.pdf"
    saved_name = _upload_sample_bill(
        client,
        orig_name,
        ["Credit Card Bill: Total Amount Due Rs. 24,850"],
    )

    # 1. POST /ask/{saved_name}: simulate stale RAG output where original_filename == saved_name (UUID)
    stale_rag_result = {
        "question": "Total due?",
        "answer": "Rs. 24,850",
        "answer_found": True,
        "response_language": {"code": "en", "name": "English"},
        "sources": [
            {
                "filename": saved_name,
                "original_filename": saved_name,  # stale UUID fallback!
                "chunk_id": 0,
                "page": 1,
                "label": "Page 1",
                "score": 0.41,
                "text": "Total Amount Due Rs. 24,850",
            }
        ],
    }
    monkeypatch.setenv("GROQ_API_KEY", "gsk_mock_key")
    with patch("routers.analysis.get_document_record", return_value={"saved_filename": saved_name, "original_filename": orig_name}), \
         patch("routers.analysis.answer_question", return_value=stale_rag_result), \
         patch("routers.analysis.try_save_chat_message", return_value={"status": "saved"}):
        r_ask = client.post(f"/ask/{saved_name}", json={"question": "Total due?"})

    assert r_ask.status_code == 200
    ask_src = r_ask.json()["sources"][0]
    assert ask_src["filename"] == saved_name  # internal ID preserved
    assert ask_src["original_filename"] == orig_name  # display name fixed!

    # 2. GET /chat/history/{saved_name}: enrich both missing and stale-UUID sources
    saved_messages = [
        {
            "message_id": "m1",
            "question": "Old missing",
            "answer": "Rs. 24,850",
            "sources": [{"filename": saved_name, "label": "Page 1", "score": 0.35}],
        },
        {
            "message_id": "m2",
            "question": "Old stale uuid",
            "answer": "Rs. 24,850",
            "sources": [{"filename": saved_name, "original_filename": saved_name, "label": "Page 1", "score": 0.38}],
        },
    ]
    with patch("routers.analysis.list_chat_messages", return_value=saved_messages), \
         patch("routers.analysis.list_document_records", return_value=[{"saved_filename": saved_name, "original_filename": orig_name}]):
        r_hist = client.get(f"/chat/history/{saved_name}")

    assert r_hist.status_code == 200
    msgs = r_hist.json()["messages"]
    for msg in msgs:
        src = msg["sources"][0]
        assert src["filename"] == saved_name  # internal ID preserved
        assert src["original_filename"] == orig_name  # display name enriched!

