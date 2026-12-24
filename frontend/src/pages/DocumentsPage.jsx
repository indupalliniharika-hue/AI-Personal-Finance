import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  UploadCloud,
  FileText,
  Trash2,
  ExternalLink,
  Download,
  Sparkles,
  Search,
  FileSearch,
  RefreshCw,
} from "lucide-react";
import {
  deleteDocument,
  extractDocument,
  extractFinancialInfo,
  fetchDocuments,
  formatFileSize,
  getApiErrorMessage,
  getReportDownloadUrl,
  summarizeDocument,
  uploadMultipleDocuments,
  uploadSingleDocument,
} from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import {
  AlertBanner,
  Badge,
  ConfirmDialog,
  EmptyState,
  Skeleton,
} from "../components/UI";

export default function DocumentsPage() {
  const { preferredLanguage, selectedLanguageObj } = useLanguage();
  const { notify } = useToast();

  const [docs, setDocs] = useState([]);
  const [dbStatus, setDbStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [busyDoc, setBusyDoc] = useState("");
  const [error, setError] = useState("");

  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [confirmTarget, setConfirmTarget] = useState(null);

  const loadDocs = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchDocuments();
      setDocs(data.documents || []);
      setDbStatus(data.database_status);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return docs.filter((d) => {
      if (q && !d.original_filename?.toLowerCase().includes(q)) return false;
      if (typeFilter !== "ALL" && d.file_type !== typeFilter) return false;
      if (statusFilter !== "ALL" && d.processing_status !== statusFilter) return false;
      return true;
    });
  }, [docs, searchTerm, typeFilter, statusFilter]);

  const handleUploadFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading(true);
    setUploadProgress(0);
    setError("");

    const onProgress = (evt) => {
      if (evt.total) setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
    };

    try {
      if (files.length === 1) {
        const res = await uploadSingleDocument(files[0], onProgress);
        notify({
          type: "success",
          title: "Upload Complete",
          message: `Uploaded "${res.original_filename}" (${formatFileSize(res.file_size_bytes)}).`,
        });
      } else {
        const res = await uploadMultipleDocuments(files, onProgress);
        notify({
          type: res.failed > 0 ? "warning" : "success",
          title: "Batch Upload Complete",
          message: `Uploaded ${res.succeeded} of ${res.total_files} file(s).${res.failed > 0 ? ` ${res.failed} failed validation.` : ""}`,
        });
      }
      await loadDocs();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Upload Failed", message: msg });
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    handleUploadFiles(e.dataTransfer.files);
  };

  const runQuickAction = async (doc, actionName, fn) => {
    setBusyDoc(`${doc.saved_filename}:${actionName}`);
    setError("");
    try {
      const res = await fn();
      if (res?.extraction_status === "ocr_not_supported" || res?.summarization_status === "ocr_not_supported") {
        notify({
          type: "warning",
          title: "OCR Unavailable",
          message: res.message || "Tesseract OCR is required for this scanned document.",
        });
      } else {
        notify({
          type: "success",
          title: `${actionName} Complete`,
          message: `Processed "${doc.original_filename}".`,
        });
      }
      await loadDocs();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: `${actionName} Failed`, message: msg });
    } finally {
      setBusyDoc("");
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    const { saved_filename, original_filename } = confirmTarget;
    setConfirmTarget(null);
    try {
      await deleteDocument(saved_filename);
      notify({
        type: "success",
        title: "Document Deleted",
        message: `Removed "${original_filename}" and its vector index.`,
      });
      await loadDocs();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Delete Failed", message: msg });
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Documents</h1>
          <p className="text-sm text-slate-600">
            Upload your financial document. Choose your language. Our AI will explain it and read it aloud for you.
          </p>
        </div>
        <button
          type="button"
          onClick={loadDocs}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
        </button>
      </div>

      {error && (
        <AlertBanner type="error" message={error} onDismiss={() => setError("")} />
      )}
      {!error && dbStatus && dbStatus.status !== "connected" && (
        <AlertBanner
          type="warning"
          title="MongoDB Metadata Offline"
          message={`${dbStatus.message} Showing locally stored files from backend/uploads.`}
        />
      )}

      {/* Drag & Drop Upload Zone */}
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`relative rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
          dragActive
            ? "border-teal-500 bg-teal-50/70 scale-[1.005]"
            : "border-slate-300 bg-white hover:border-teal-400"
        }`}
      >
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-teal-600 text-white shadow-sm">
          <UploadCloud className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="text-sm font-bold text-navy-900">
          {uploading
            ? `Uploading... ${uploadProgress}%`
            : "Drag & drop your financial documents here"}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          PDF, DOCX, JPG, JPEG, or PNG · Maximum 10 MB per file
        </p>

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <label
            htmlFor="doc-upload-input"
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 transition-colors"
          >
            Browse Files
            <input
              id="doc-upload-input"
              type="file"
              multiple
              accept=".pdf,.docx,.jpg,.jpeg,.png"
              onChange={(e) => {
                handleUploadFiles(e.target.files);
                e.target.value = "";
              }}
              disabled={uploading}
              className="sr-only"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap justify-center gap-1.5 text-[10px] font-semibold text-slate-500">
          {["PDF", "DOCX", "JPG", "JPEG", "PNG"].map((fmt) => (
            <span key={fmt} className="rounded-md bg-slate-100 px-2 py-0.5">
              .{fmt}
            </span>
          ))}
        </div>

        {uploading && (
          <div className="mx-auto mt-4 max-w-sm h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
            <div
              className="h-full bg-gradient-to-r from-navy-800 to-teal-500 transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by filename..."
            aria-label="Filter documents by filename"
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-800 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
          />
        </div>
        <select
          aria-label="Filter by file type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          <option value="ALL">All Types</option>
          <option value="PDF">PDF</option>
          <option value="DOCX">DOCX</option>
          <option value="JPG">JPG</option>
          <option value="JPEG">JPEG</option>
          <option value="PNG">PNG</option>
        </select>
        <select
          aria-label="Filter by processing status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          <option value="ALL">All Statuses</option>
          <option value="uploaded">Uploaded</option>
          <option value="extracted">Extracted</option>
          <option value="summarized">Summarized</option>
          <option value="ocr_not_supported">OCR Required</option>
        </select>
      </div>

      {/* Document Cards Grid */}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : filteredDocs.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={docs.length === 0 ? "No documents uploaded yet" : "No documents match your filters"}
          description={
            docs.length === 0
              ? "Drag and drop a loan agreement, bank statement, or insurance policy above to get started."
              : "Try clearing your search or changing the file type / status filter."
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredDocs.map((doc) => {
            const isBusy = busyDoc.startsWith(`${doc.saved_filename}:`);
            return (
              <article
                key={doc.saved_filename}
                className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition-all hover:shadow-card-hover hover:border-teal-200"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-800 text-[11px] font-extrabold ring-1 ring-navy-100">
                      {doc.file_type}
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-navy-900 truncate" title={doc.original_filename}>
                        {doc.original_filename}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatFileSize(doc.file_size_bytes)} ·{" "}
                        {doc.uploaded_at
                          ? new Date(doc.uploaded_at).toLocaleDateString()
                          : ""}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      doc.processing_status === "summarized"
                        ? "teal"
                        : doc.processing_status === "extracted"
                        ? "blue"
                        : doc.processing_status === "ocr_not_supported"
                        ? "amber"
                        : "slate"
                    }
                  >
                    {doc.processing_status}
                  </Badge>
                </div>

                {/* Quick action buttons */}
                <div className="mt-4 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      runQuickAction(doc, "Extract", () => extractDocument(doc.saved_filename))
                    }
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Extract
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      runQuickAction(doc, "Summarize", () =>
                        summarizeDocument(doc.saved_filename, preferredLanguage)
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Summarize ({selectedLanguageObj.code.toUpperCase()})
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      runQuickAction(doc, "Financial Info", () =>
                        extractFinancialInfo(doc.saved_filename, true)
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <FileSearch className="h-3 w-3" aria-hidden="true" />
                    Fields
                  </button>
                </div>

                {isBusy && (
                  <p className="mt-2 text-[11px] font-medium text-teal-700">
                    Running {busyDoc.split(":")[1]}...
                  </p>
                )}

                <div className="mt-auto pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                  <Link
                    to={`/documents/${encodeURIComponent(doc.saved_filename)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800 transition-colors"
                  >
                    Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                  <div className="flex items-center gap-1.5">
                    <a
                      href={getReportDownloadUrl(doc.saved_filename, {
                        useAi: false,
                        language: preferredLanguage,
                      })}
                      title="Download PDF Report"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                      aria-label={`Download PDF report for ${doc.original_filename}`}
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(doc)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                      aria-label={`Delete ${doc.original_filename}`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Delete Document?"
        message={`This will permanently remove "${confirmTarget?.original_filename}", its FAISS vector index, and its MongoDB summary records.`}
        confirmLabel="Delete Permanently"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
