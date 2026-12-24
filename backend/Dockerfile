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

# Install Python dependencies first for better Docker layer caching
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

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
