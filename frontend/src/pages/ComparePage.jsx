import React, { useEffect, useState } from "react";
import { GitCompareArrows } from "lucide-react";
import { compareDocuments, fetchDocuments, getApiErrorMessage } from "../api/client";
import { AlertBanner, Badge, LoadingSpinner } from "../components/UI";

export default function ComparePage() {
  const [docs, setDocs] = useState([]);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchDocuments()
      .then((res) => {
        const list = res.documents || [];
        setDocs(list);
        if (list.length >= 2) {
          setFirst(list[0].saved_filename);
          setSecond(list[1].saved_filename);
        }
      })
      .catch((err) => setError(getApiErrorMessage(err)));
  }, []);

  const handleCompare = async () => {
    if (!first || !second || first === second) {
      setError("Please select two different documents to compare.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await compareDocuments(first, second, useAi);
      setResult(res);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Compare Documents</h1>
        <p className="text-sm text-slate-600">
          Side-by-side comparison showing common values, differences, fields unique to each document, and source pages.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[200px]">
          <label htmlFor="cmp-first" className="text-xs font-semibold text-slate-600 block mb-1">
            First Document
          </label>
          <select
            id="cmp-first"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select document...</option>
            {docs.map((d) => (
              <option key={d.saved_filename} value={d.saved_filename}>{d.original_filename}</option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[200px]">
          <label htmlFor="cmp-second" className="text-xs font-semibold text-slate-600 block mb-1">
            Second Document
          </label>
          <select
            id="cmp-second"
            value={second}
            onChange={(e) => setSecond(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select document...</option>
            {docs.map((d) => (
              <option key={d.saved_filename} value={d.saved_filename}>{d.original_filename}</option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 pb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={useAi}
            onChange={(e) => setUseAi(e.target.checked)}
            className="accent-brand-600"
          />
          Use Groq AI
        </label>

        <button
          type="button"
          onClick={handleCompare}
          disabled={loading || docs.length < 2}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
          Compare
        </button>
      </div>

      {loading && <LoadingSpinner label="Comparing documents..." />}

      {result?.field_comparison && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 shadow-sm">
            <strong>Summary:</strong> {result.overall_summary}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Field</th>
                  <th className="px-4 py-3">Document A</th>
                  <th className="px-4 py-3">Document B</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.entries(result.field_comparison).map(([field, item]) => (
                  <tr key={field}>
                    <td className="px-4 py-2.5 font-medium text-slate-900 capitalize">
                      {field.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-2.5">
                      {item.document_a}
                      {item.document_a_source && (
                        <span className="block text-[11px] text-slate-400">{item.document_a_source}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {item.document_b}
                      {item.document_b_source && (
                        <span className="block text-[11px] text-slate-400">{item.document_b_source}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          item.status === "same"
                            ? "green"
                            : item.status === "different"
                            ? "amber"
                            : item.status === "not_found_in_both"
                            ? "slate"
                            : "blue"
                        }
                      >
                        {item.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{item.difference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
