import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { UploadCloud, FileText, Trash2, ExternalLink } from "lucide-react";
import {
  deleteDocument,
  fetchDocuments,
  getApiErrorMessage,
  uploadMultipleDocuments,
  uploadSingleDocument,
} from "../api/client";
import { AlertBanner, Badge, LoadingSpinner } from "../components/UI";

export default function DocumentsPage() {
  const [docs, setDocs] = useState([]);
  const [dbStatus, setDbStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState(null);

  const loadDocs = async () => {
    setLoading(true);
    try {
      const data = await fetchDocuments();
      setDocs(data.documents || []);
      setDbStatus(data.database_status);
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const handleFileChange = async (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    setUploading(true);
    setMessage(null);
    try {
      if (files.length === 1) {
        const res = await uploadSingleDocument(files[0]);
        setMessage({
          type: "success",
          text: `Uploaded "${res.original_filename}" successfully.`,
        });
      } else {
        const res = await uploadMultipleDocuments(files);
        setMessage({
          type: res.failed > 0 ? "warning" : "success",
          text: `Uploaded ${res.succeeded} of ${res.total_files} file(s).${res.failed > 0 ? ` ${res.failed} failed validation.` : ""}`,
        });
      }
      await loadDocs();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const handleDelete = async (savedFilename, displayName) => {
    if (!window.confirm(`Delete "${displayName}" and its vector index?`)) return;
    try {
      await deleteDocument(savedFilename);
      setMessage({ type: "success", text: `Deleted "${displayName}".` });
      await loadDocs();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Documents & Upload</h1>
        <p className="text-sm text-slate-600">
          Upload PDF, DOCX, JPG, JPEG, or PNG financial documents (max 10 MB each).
        </p>
      </div>

      {message && (
        <AlertBanner
          type={message.type}
          message={message.text}
          onDismiss={() => setMessage(null)}
        />
      )}

      {/* Upload Box */}
      <label
        htmlFor="doc-upload-input"
        className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white p-8 text-center cursor-pointer hover:border-brand-500 hover:bg-brand-50/40 transition-colors"
      >
        <UploadCloud className="h-10 w-10 text-brand-500 mb-2" aria-hidden="true" />
        <span className="text-sm font-semibold text-slate-900">
          {uploading ? "Uploading document(s)..." : "Click to select one or multiple documents"}
        </span>
        <span className="mt-1 text-xs text-slate-500">
          Supported: PDF, DOCX, JPG, JPEG, PNG (scanned PDFs/images require Tesseract OCR on server)
        </span>
        <input
          id="doc-upload-input"
          type="file"
          multiple
          accept=".pdf,.docx,.jpg,.jpeg,.png"
          onChange={handleFileChange}
          disabled={uploading}
          className="sr-only"
        />
      </label>

      {dbStatus && dbStatus.status !== "connected" && (
        <AlertBanner type="warning" message={`Database note: ${dbStatus.message}`} />
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden" aria-label="Uploaded documents list">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Uploaded Documents ({docs.length})</h2>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading documents..." />
        ) : docs.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">No documents uploaded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Document</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.map((doc) => (
                  <tr key={doc.saved_filename} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-brand-600 shrink-0" aria-hidden="true" />
                        <span className="font-medium text-slate-900 break-all">{doc.original_filename}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">{doc.file_type}</td>
                    <td className="px-4 py-3 text-slate-600">{(doc.file_size_bytes / 1024).toFixed(1)} KB</td>
                    <td className="px-4 py-3">
                      <Badge variant={doc.processing_status === "summarized" ? "green" : doc.processing_status === "ocr_not_supported" ? "amber" : "slate"}>
                        {doc.processing_status}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <Link
                        to={`/documents/${encodeURIComponent(doc.saved_filename)}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 mr-2"
                      >
                        Explore <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleDelete(doc.saved_filename, doc.original_filename)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                        aria-label={`Delete ${doc.original_filename}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
