FROM python:3.11-slim

# Prevent Python from buffering stdout/stderr or writing .pyc files
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf_cache \
    UPLOAD_DIR=/var/data/uploads \
    VECTOR_STORE_DIR=/var/data/vector_store \
    TESSERACT_CMD=/usr/bin/tesseract \
    PORT=8000

# System dependencies: Tesseract OCR + OpenMP (faiss-cpu / torch) + CA certificates
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-eng \
    libgomp1 \
    libglib2.0-0 \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Step 1: Install CPU-only PyTorch exclusively from PyTorch's CPU wheel index.
# Using --index-url (not --extra-index-url) guarantees PyPI CUDA wheels and
# nvidia-* packages are never downloaded on Linux.
RUN pip install --no-cache-dir "torch==2.16.0" --index-url https://download.pytorch.org/whl/cpu

# Step 2: Install remaining Python dependencies (cached separately from PyTorch).
# torch==2.16.0+cpu satisfies sentence-transformers' requirement (torch>=2.2),
# so pip keeps the CPU build without replacing it with a GPU wheel.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Step 3: Verify CPU-only PyTorch, zero nvidia-* packages, and working ML + TTS imports.
RUN python -c "import importlib.metadata as m, torch, sentence_transformers, transformers, huggingface_hub, click, faiss, gtts, edge_tts; \
    assert torch.version.cuda is None, f'Expected CPU-only torch, got CUDA {torch.version.cuda}'; \
    nvidia = sorted(d.metadata['Name'] for d in m.distributions() if (d.metadata['Name'] or '').lower().startswith('nvidia-')); \
    assert not nvidia, f'Unexpected NVIDIA CUDA packages installed: {nvidia}'; \
    print(f'Verified CPU-only stack: torch={torch.__version__}, sentence-transformers={sentence_transformers.__version__}, transformers={transformers.__version__}, huggingface-hub={huggingface_hub.__version__}, click={click.__version__}, faiss={faiss.__version__}, gTTS={gtts.__version__}')"

# Pre-download embedding model into image cache for fast, reliable cold starts
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2')"

# Copy application source (secrets, venv, uploads, vector_store excluded via .dockerignore)
COPY . .

# Ensure default persistent disk mount subdirectories exist
RUN mkdir -p /var/data/uploads /var/data/vector_store

EXPOSE 8000

# Keep exactly 1 worker initially so in-memory JWT revocation & rate limiting stay consistent.
# Use --proxy-headers so client IPs and HTTPS scheme are respected behind Render's proxy.
CMD ["sh", "-c", "mkdir -p \"$UPLOAD_DIR\" \"$VECTOR_STORE_DIR\" && exec uvicorn main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
