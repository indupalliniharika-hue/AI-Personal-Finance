import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, GitCompareArrows } from "lucide-react";
import { compareDocuments, fetchDocuments, getApiErrorMessage } from "../api/client";
import { useToast } from "../context/ToastContext";
import { AlertBanner, Badge, EmptyState, LoadingSpinner } from "../components/UI";

const FILTER_TABS = [
  { id: "all", label: "All Fields" },
  { id: "same", label: "Common" },
  { id: "different", label: "Differences" },
  { id: "only_in_first", label: "Only in First" },
  { id: "only_in_second", label: "Only in Second" },
  { id: "not_found_in_both", label: "Missing" },
];

export default function ComparePage() {
  const { notify } = useToast();
  const [docs, setDocs] = useState([]);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState(null);
  const [filterStatus, setFilterStatus] = useState("all");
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
    setFilterStatus("all");
    try {
      const res = await compareDocuments(first, second, useAi);
      if (res?.comparison_status === "ocr_not_supported") {
        setResult(null);
        const msg = res.message || "One of the selected documents is a scanned PDF requiring OCR.";
        setError(msg);
        notify({ type: "warning", title: "OCR Required", message: msg });
        return;
      }
      setResult(res);
      notify({
        type: "success",
        title: "Comparison Ready",
        message: res.overall_summary || "Documents compared successfully.",
      });
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Comparison Failed", message: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleSwap = () => {
    setFirst(second);
    setSecond(first);
  };

  const fieldEntries = useMemo(() => {
    const fc = result?.field_comparison || {};
    return Object.entries(fc).filter(([, item]) =>
      filterStatus === "all" ? true : item.status === filterStatus
    );
  }, [result, filterStatus]);

  const counts = useMemo(() => {
    const fc = Object.values(result?.field_comparison || {});
    return {
      all: fc.length,
      same: fc.filter((x) => x.status === "same").length,
      different: fc.filter((x) => x.status === "different").length,
      only_in_first: fc.filter((x) => x.status === "only_in_first").length,
      only_in_second: fc.filter((x) => x.status === "only_in_second").length,
      not_found_in_both: fc.filter((x) => x.status === "not_found_in_both").length,
    };
  }, [result]);

  const firstLabel = docs.find((d) => d.saved_filename === first)?.original_filename || "First Document";
  const secondLabel = docs.find((d) => d.saved_filename === second)?.original_filename || "Second Document";

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Compare Documents</h1>
        <p className="text-sm text-slate-600">
          Side-by-side comparison highlighting common terms, differences, unique fields, missing data, and page citations.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <label htmlFor="cmp-first" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
            First Document
          </label>
          <select
            id="cmp-first"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-navy-900"
          >
            <option value="">Select document...</option>
            {docs.map((d) => (
              <option key={d.saved_filename} value={d.saved_filename}>{d.original_filename}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleSwap}
          className="mb-0.5 rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50 hover:text-navy-900"
          title="Swap documents"
          aria-label="Swap first and second documents"
        >
          <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex-1 min-w-[200px]">
          <label htmlFor="cmp-second" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
            Second Document
          </label>
          <select
            id="cmp-second"
            value={second}
            onChange={(e) => setSecond(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-navy-900"
          >
            <option value="">Select document...</option>
            {docs.map((d) => (
              <option key={d.saved_filename} value={d.saved_filename}>{d.original_filename}</option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pb-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={useAi}
            onChange={(e) => setUseAi(e.target.checked)}
            className="accent-teal-600"
          />
          Use Groq AI
        </label>

        <button
          type="button"
          onClick={handleCompare}
          disabled={loading || docs.length < 2}
          className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 transition-colors"
        >
          <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
          Compare
        </button>
      </div>

      {docs.length < 2 && !loading && (
        <EmptyState
          icon={GitCompareArrows}
          title="Upload at least two documents to compare"
          description="Comparing two loan offers, credit cards, or insurance policies helps spot hidden differences."
        />
      )}

      {loading && <LoadingSpinner label="Comparing documents side by side..." />}

      {result?.field_comparison && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 text-sm text-navy-900">
            <strong>Comparison Summary:</strong> {result.overall_summary}
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1.5">
            {FILTER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterStatus(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  filterStatus === t.id
                    ? "bg-white text-navy-900 shadow-sm"
                    : "text-slate-600 hover:text-navy-900"
                }`}
              >
                {t.label} ({counts[t.id] || 0})
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white overflow-x-auto shadow-card">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Financial Field</th>
                  <th className="px-4 py-3">{firstLabel}</th>
                  <th className="px-4 py-3">{secondLabel}</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fieldEntries.map(([field, item]) => (
                  <tr
                    key={field}
                    className={
                      item.status === "different"
                        ? "bg-amber-50/40"
                        : item.status === "same"
                        ? "bg-teal-50/20"
                        : ""
                    }
                  >
                    <td className="px-5 py-3 font-semibold text-navy-900 capitalize">
                      {field.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className={item.document_a === "Not found" ? "text-slate-400 italic" : "text-slate-900 font-medium"}>
                        {item.document_a}
                      </span>
                      {item.document_a_source && (
                        <span className="block text-[11px] text-slate-400">{item.document_a_source}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className={item.document_b === "Not found" ? "text-slate-400 italic" : "text-slate-900 font-medium"}>
                        {item.document_b}
                      </span>
                      {item.document_b_source && (
                        <span className="block text-[11px] text-slate-400">{item.document_b_source}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge
                        variant={
                          item.status === "same"
                            ? "teal"
                            : item.status === "different"
                            ? "amber"
                            : item.status === "not_found_in_both"
                            ? "slate"
                            : "blue"
                        }
                      >
                        {item.status.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{item.difference}</td>
                  </tr>
                ))}
                {fieldEntries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                      No fields match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
