"""Document text extraction for PDF, DOCX, JPG, JPEG, and PNG files."""

import io
import os
import shutil
from pathlib import Path
from typing import Any

import docx
import pytesseract
from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from config import get_tesseract_cmd

WINDOWS_TESSERACT_PATHS = (
    Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
    Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
    Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Tesseract-OCR" / "tesseract.exe",
    Path(os.environ.get("LOCALAPPDATA", "")) / "Tesseract-OCR" / "tesseract.exe",
)


def get_tesseract_setup_instructions() -> str:
    """Return concise Windows setup instructions for Tesseract OCR."""
    return (
        "Install Tesseract OCR for Windows (for example from UB-Mannheim/tesseract releases), "
        "then either add the install folder (typically C:\\Program Files\\Tesseract-OCR) to PATH "
        "or set TESSERACT_CMD=C:\\Program Files\\Tesseract-OCR\\tesseract.exe in backend/.env."
    )


class EmptyDocumentError(Exception):
    """Raised when a document has no readable text."""


class ScannedPDFError(Exception):
    """Raised when a PDF has pages but no selectable text (likely scanned)."""


class TesseractUnavailableError(Exception):
    """Raised when the Tesseract OCR engine is not installed or not in PATH."""


def configure_tesseract() -> str | None:
    """Locate Tesseract OCR via TESSERACT_CMD, system PATH, or standard Windows paths."""
    configured_cmd = get_tesseract_cmd()
    if configured_cmd and Path(configured_cmd).exists():
        pytesseract.pytesseract.tesseract_cmd = configured_cmd
        return configured_cmd

    on_path = shutil.which("tesseract")
    if on_path:
        pytesseract.pytesseract.tesseract_cmd = on_path
        return on_path

    for candidate in WINDOWS_TESSERACT_PATHS:
        if candidate.exists():
            pytesseract.pytesseract.tesseract_cmd = str(candidate)
            return str(candidate)

    return None


def is_tesseract_available() -> bool:
    """Return True if the Tesseract OCR binary can be located."""
    return configure_tesseract() is not None


def _ocr_image_bytes(image_bytes: bytes) -> str:
    """Run Tesseract OCR on raw image bytes extracted from a PDF page."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as image:
            return pytesseract.image_to_string(image).strip()
    except pytesseract.TesseractNotFoundError as exc:
        raise TesseractUnavailableError(
            "Tesseract OCR is not installed or not found in system PATH. "
            + get_tesseract_setup_instructions()
        ) from exc
    except (UnidentifiedImageError, OSError):
        return ""


def _extract_images_from_pdf_page(page: Any) -> list[bytes]:
    """Safely extract embedded image byte streams from a pypdf page object."""
    raw_images: list[bytes] = []
    try:
        page_images = list(getattr(page, "images", []))
    except Exception:
        return raw_images

    for img_file in page_images:
        data = getattr(img_file, "data", None)
        if isinstance(data, (bytes, bytearray)) and data:
            raw_images.append(bytes(data))
            continue
        pil_img = getattr(img_file, "image", None)
        if pil_img is not None:
            buf = io.BytesIO()
            try:
                pil_img.save(buf, format="PNG")
                raw_images.append(buf.getvalue())
            except Exception:
                continue
    return raw_images


def extract_pages_from_pdf(file_path: Path) -> list[dict[str, Any]]:
    """Extract selectable text page-by-page from a PDF file using pypdf, with OCR fallback.

    For pages that contain no selectable text:
    - Embedded images are extracted and passed to Tesseract OCR when available.
    - Page numbers are preserved and OCR pages are labeled "Page N (OCR)".
    - If a PDF is scanned (images present, no text) and Tesseract is unavailable,
      ScannedPDFError is raised with Windows setup instructions.
    - If a PDF has neither selectable text nor embedded images, EmptyDocumentError is raised.
    """
    tesseract_ready = is_tesseract_available()
    scanned_pages_without_ocr: list[int] = []
    ocr_attempted_pages: list[int] = []

    try:
        reader = PdfReader(str(file_path))

        if reader.is_encrypted:
            raise ValueError("Encrypted PDF files are not supported.")

        if len(reader.pages) == 0:
            raise EmptyDocumentError("The PDF document is empty (no pages found).")

        pages: list[dict[str, Any]] = []
        for idx, page in enumerate(reader.pages, start=1):
            page_text = (page.extract_text() or "").strip()
            if page_text:
                pages.append(
                    {
                        "page": idx,
                        "label": f"Page {idx}",
                        "text": page_text,
                        "ocr_used": False,
                    }
                )
                continue

            # No selectable text on this page — inspect embedded images for OCR fallback
            embedded_images = _extract_images_from_pdf_page(page)
            if not embedded_images:
                continue

            if not tesseract_ready:
                scanned_pages_without_ocr.append(idx)
                continue

            ocr_attempted_pages.append(idx)
            ocr_parts: list[str] = []
            for img_bytes in embedded_images:
                text = _ocr_image_bytes(img_bytes)
                if text:
                    ocr_parts.append(text)

            combined_ocr = "\n".join(ocr_parts).strip()
            if combined_ocr:
                pages.append(
                    {
                        "page": idx,
                        "label": f"Page {idx} (OCR)",
                        "text": combined_ocr,
                        "ocr_used": True,
                    }
                )
    except PyPdfError as exc:
        raise ValueError("The PDF file appears to be corrupted or invalid.") from exc

    if not pages:
        if scanned_pages_without_ocr:
            raise ScannedPDFError(
                "No selectable text was found in this PDF. It appears to be a scanned PDF "
                f"(pages requiring OCR: {scanned_pages_without_ocr}), but Tesseract OCR is not "
                "installed or configured on this server. "
                + get_tesseract_setup_instructions()
            )
        if ocr_attempted_pages:
            raise EmptyDocumentError(
                "Tesseract OCR ran on the scanned PDF pages, but no readable text was detected."
            )
        raise EmptyDocumentError(
            "The PDF document contains no selectable text or scannable images."
        )

    return pages


def extract_text_from_pdf(file_path: Path) -> str:
    """Extract selectable text from a PDF file using pypdf."""
    pages = extract_pages_from_pdf(file_path)
    return "\n\n".join(page["text"] for page in pages)


def extract_pages_from_docx(file_path: Path) -> list[dict[str, Any]]:
    """Extract text from paragraphs and tables in a DOCX file using python-docx."""
    try:
        document = docx.Document(str(file_path))
    except Exception as exc:
        raise ValueError("The DOCX file appears to be corrupted or invalid.") from exc

    paragraph_lines: list[str] = []
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            paragraph_lines.append(text)

    table_lines: list[str] = []
    for table_idx, table in enumerate(document.tables, start=1):
        rows_for_table: list[str] = []
        for row in table.rows:
            seen_cells: set[int] = set()
            row_values: list[str] = []
            for cell in row.cells:
                # Avoid repeating text from merged cells in python-docx
                cell_id = id(cell._tc)
                if cell_id in seen_cells:
                    continue
                seen_cells.add(cell_id)
                val = cell.text.strip()
                if val:
                    row_values.append(val)
            if row_values:
                rows_for_table.append(" | ".join(row_values))
        if rows_for_table:
            table_lines.append(f"[Table {table_idx}]\n" + "\n".join(rows_for_table))

    sections: list[dict[str, Any]] = []
    if paragraph_lines:
        sections.append({"page": 1, "label": "Document Body", "text": "\n".join(paragraph_lines)})
    if table_lines:
        sections.append(
            {"page": len(sections) + 1, "label": "Tables", "text": "\n\n".join(table_lines)}
        )

    if not sections:
        raise EmptyDocumentError("The DOCX document is empty or contains no readable text.")

    return sections


def extract_text_from_docx(file_path: Path) -> str:
    """Extract combined text from paragraphs and tables in a DOCX file."""
    try:
        document = docx.Document(str(file_path))
    except Exception as exc:
        raise ValueError("The DOCX file appears to be corrupted or invalid.") from exc

    parts: list[str] = []

    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            parts.append(text)

    for table in document.tables:
        for row in table.rows:
            seen_cells: set[int] = set()
            row_values: list[str] = []
            for cell in row.cells:
                cell_id = id(cell._tc)
                if cell_id in seen_cells:
                    continue
                seen_cells.add(cell_id)
                val = cell.text.strip()
                if val:
                    row_values.append(val)
            if row_values:
                parts.append(" | ".join(row_values))

    if not parts:
        raise EmptyDocumentError("The DOCX document is empty or contains no readable text.")

    return "\n".join(parts)


def extract_text_from_image(file_path: Path) -> str:
    """Extract text from JPG, JPEG, or PNG images using Pillow and pytesseract."""
    configure_tesseract()
    try:
        with Image.open(file_path) as image:
            text = pytesseract.image_to_string(image).strip()
    except pytesseract.TesseractNotFoundError as exc:
        raise TesseractUnavailableError(
            "Tesseract OCR is not installed or not found in system PATH. "
            + get_tesseract_setup_instructions()
        ) from exc
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("The image file appears to be corrupted or invalid.") from exc

    if not text:
        raise EmptyDocumentError("No readable text was detected in the image.")

    return text


def extract_document_pages(file_path: Path) -> tuple[str, list[dict[str, Any]]]:
    """Extract document text split into page or section records.

    Returns (file_type, [{"page": int, "label": str, "text": str}, ...]).
    """
    extension = file_path.suffix.lower()
    file_type = extension.lstrip(".").upper()

    if extension == ".pdf":
        return file_type, extract_pages_from_pdf(file_path)
    if extension == ".docx":
        return file_type, extract_pages_from_docx(file_path)
    if extension in {".jpg", ".jpeg", ".png"}:
        text = extract_text_from_image(file_path)
        return file_type, [{"page": 1, "label": "Image OCR", "text": text}]

    raise ValueError(f"Unsupported file type '{extension or 'unknown'}'.")


def extract_document_text(file_path: Path) -> tuple[str, str]:
    """Dispatch text extraction based on the file extension.

    Returns a tuple of (file_type, extracted_text).
    """
    extension = file_path.suffix.lower()
    file_type = extension.lstrip(".").upper()

    if extension == ".pdf":
        return file_type, extract_text_from_pdf(file_path)
    if extension == ".docx":
        return file_type, extract_text_from_docx(file_path)
    if extension in {".jpg", ".jpeg", ".png"}:
        return file_type, extract_text_from_image(file_path)

    raise ValueError(f"Unsupported file type '{extension or 'unknown'}'.")
