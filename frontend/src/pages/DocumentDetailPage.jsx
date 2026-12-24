import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  Globe,
  Volume2,
  Sparkles,
  FileSearch,
  History,
  BookOpen,
  Printer,
} from "lucide-react";
import {
  detectDocumentLanguage,
  explainTerm,
  extractDocument,
  extractFinancialInfo,
  fetchDocumentDetails,
  fetchSummaryHistory,
  getApiErrorMessage,
  getReportDownloadUrl,
  prepareTTS,
  summarizeDocument,
  translateDocument,
} from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { AlertBanner, Badge, LoadingSpinner } from "../components/UI";
import TTSPlayer from "../components/TTSPlayer";

export default function DocumentDetailPage() {
  const { filename } = useParams();
  const decodedName = decodeURIComponent(filename || "");
  const { preferredLanguage, selectedLanguageObj } = useLanguage();

  const [activeTab, setActiveTab] = useState("overview");
  const [details, setDetails] = useState(null);
  const [extracted, setExtracted] = useState(null);
  const [detectedLang, setDetectedLang] = useState(null);
  const [translation, setTranslation] = useState(null);
  const [summary, setSummary] = useState(null);
  const [summaryHistory, setSummaryHistory] = useState([]);
  const [financialInfo, setFinancialInfo] = useState(null);
  const [ttsData, setTtsData] = useState(null);
  const [ttsMode, setTtsMode] = useState("original");

  const [termInput, setTermInput] = useState("");
  const [termResult, setTermResult] = useState(null);

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetchDocumentDetails(decodedName)
      .then((d) => active && setDetails(d))
      .catch((err) => active && setError(getApiErrorMessage(err)));
    fetchSummaryHistory(decodedName)
      .then((h) => active && setSummaryHistory(h.summaries || []))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [decodedName]);

  const runAction = async (label, fn) => {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const handleExtractAndDetect = () =>
    runAction("Extracting text & detecting language...", async () => {
      const [ext, lang] = await Promise.all([
        extractDocument(decodedName),
        detectDocumentLanguage(decodedName),
      ]);
      setExtracted(ext);
      setDetectedLang(lang);
      if (ext.extraction_status === "ocr_not_supported") {
        setError(ext.message || "Scanned PDF detected; Tesseract OCR is unavailable on the server.");
      }
    });

  const handleTranslate = () =>
    runAction(`Translating into ${selectedLanguageObj.name}...`, async () => {
      const res = await translateDocument(decodedName, preferredLanguage);
      setTranslation(res);
      if (res.translation_status === "ocr_not_supported") {
        setError(res.message);
      }
    });

  const handleSummarize = () =>
    runAction(`Generating summary in ${selectedLanguageObj.name}...`, async () => {
      const res = await summarizeDocument(decodedName, preferredLanguage);
      setSummary(res);
      fetchSummaryHistory(decodedName)
        .then((h) => setSummaryHistory(h.summaries || []))
        .catch(() => {});
    });

  const handleFinancialInfo = (useAi) =>
    runAction(useAi ? "Extracting financial fields (AI)..." : "Extracting financial fields (Rules)...", async () => {
      const res = await extractFinancialInfo(decodedName, useAi);
      setFinancialInfo(res);
    });

  const handlePrepareTTS = (mode) =>
    runAction(`Preparing audio segments (${mode})...`, async () => {
      setTtsMode(mode);
      if (mode === "translated") {
        const overrideText = translation?.pages?.map((p) => p.translated_text).join("\n\n");
        const res = await prepareTTS(decodedName, {
          language: preferredLanguage,
          translate: !overrideText,
          override_text: overrideText || undefined,
          override_label: `${selectedLanguageObj.name} Translation`,
        });
        setTtsData(res);
      } else {
        const res = await prepareTTS(decodedName, {
          language: detectedLang?.primary_language || undefined,
          translate: false,
        });
        setTtsData(res);
      }
    });

  const handleExplainTerm = (e) => {
    e.preventDefault();
    if (!termInput.trim()) return;
    runAction(`Explaining "${termInput}" in ${selectedLanguageObj.name}...`, async () => {
      const res = await explainTerm(termInput.trim(), preferredLanguage, extracted?.extracted_text?.slice(0, 800) || "");
      setTermResult(res);
    });
  };

  const tabs = [
    { id: "overview", label: "Summary & Translate", icon: Globe },
    { id: "fields", label: "Financial Fields", icon: FileSearch },
    { id: "tts", label: "Read Aloud (TTS)", icon: Volume2 },
    { id: "terms", label: "Term Explainer", icon: BookOpen },
    { id: "history", label: `History (${summaryHistory.length})`, icon: History },
  ];

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/documents" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline mb-1">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Documents
          </Link>
          <h1 className="text-2xl font-bold text-slate-900 break-all">
            {details?.original_filename || decodedName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {details?.file_type} · {details?.file_size_bytes ? `${(details.file_size_bytes / 1024).toFixed(1)} KB` : ""} · Explanation Language:{" "}
            <strong>{selectedLanguageObj.name} ({selectedLanguageObj.native_name})</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print View
          </button>
          <a
            href={getReportDownloadUrl(decodedName, { useAi: true, language: preferredLanguage })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download PDF Report
          </a>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}
      {busy && <LoadingSpinner label={busy} />}

      {/* Tabs */}
      <div className="no-print flex flex-wrap gap-1 border-b border-slate-200 pb-2" role="tablist" aria-label="Document analysis tabs">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === id
                ? "bg-brand-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview, Language Detection, Translation & Summary */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="no-print flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExtractAndDetect}
              disabled={Boolean(busy)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Extract & Detect Language
            </button>
            <button
              type="button"
              onClick={handleTranslate}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              Translate to {selectedLanguageObj.name}
            </button>
            <button
              type="button"
              onClick={handleSummarize}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Summarize in {selectedLanguageObj.name}
            </button>
          </div>

          {detectedLang && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-slate-900">Detected Document Language:</span>
              <Badge variant={detectedLang.reliable ? "green" : "amber"}>
                {detectedLang.primary_language_name} ({Math.round((detectedLang.confidence || 0) * 100)}%)
              </Badge>
              {detectedLang.is_mixed_language && <Badge variant="purple">Mixed Language</Badge>}
              <span className="text-xs text-slate-600">{detectedLang.message}</span>
            </div>
          )}

          {summary?.summary && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">Simple Summary</h2>
                <Badge variant="blue">{summary.language?.name || selectedLanguageObj.name}</Badge>
              </div>
              <p className="text-sm text-slate-800 leading-relaxed">{summary.summary.simple_summary}</p>
              {summary.summary.financial_terms?.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase text-slate-500 mb-2">Key Terms Explained</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {summary.summary.financial_terms.map((t, idx) => (
                      <div key={idx} className="rounded-lg bg-slate-50 p-3 text-xs">
                        <p className="font-bold text-slate-900">{t.term}</p>
                        <p className="text-slate-700 mt-0.5">{t.explanation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                {[
                  ["Amounts", summary.summary.amounts],
                  ["Interest Rates", summary.summary.interest_rates],
                  ["EMI", summary.summary.emi],
                  ["Fees", summary.summary.fees],
                  ["Penalties", summary.summary.penalties],
                  ["Payment Dates", summary.summary.payment_dates],
                  ["Missing Information", summary.summary.missing_information],
                ].map(([label, list]) => (
                  <div key={label} className="rounded-lg border border-slate-100 p-3">
                    <h4 className="font-semibold text-slate-800 mb-1">{label}</h4>
                    {list?.length ? (
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                        {list.map((x, i) => <li key={i}>{x}</li>)}
                      </ul>
                    ) : (
                      <p className="text-slate-400 italic">Not found in the document.</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {translation?.pages?.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">
                  Side-by-Side: Original vs {translation.target_language?.name}
                </h2>
                {translation.translation_notes && (
                  <span className="text-xs text-amber-700">{translation.translation_notes}</span>
                )}
              </div>
              {translation.simplified_explanation && (
                <div className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
                  <strong>Simple Explanation:</strong> {translation.simplified_explanation}
                </div>
              )}
              {translation.pages.map((p) => (
                <div key={p.page} className="grid gap-4 md:grid-cols-2 border-t border-slate-100 pt-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase text-slate-500 mb-1.5">
                      Original — {p.label}
                    </h3>
                    <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-800 font-sans">
                      {p.original_text}
                    </pre>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold uppercase text-brand-600 mb-1.5">
                      {translation.target_language?.name} Translation — {p.label}
                    </h3>
                    <pre className="whitespace-pre-wrap rounded-lg bg-blue-50/50 p-3 text-xs text-slate-900 font-sans">
                      {p.translated_text}
                    </pre>
                  </div>
                </div>
              ))}
            </section>
          )}

          {!translation && extracted?.pages?.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900 mb-3">Extracted Original Text</h2>
              {extracted.pages.map((p) => (
                <div key={p.page} className="mb-4 last:mb-0">
                  <p className="text-xs font-semibold text-slate-500 mb-1">{p.label}</p>
                  <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-800 font-sans">
                    {p.text}
                  </pre>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {/* Tab 2: Structured 12-Field Extraction */}
      {activeTab === "fields" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleFinancialInfo(true)}
              disabled={Boolean(busy)}
              className="rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Extract with Groq AI
            </button>
            <button
              type="button"
              onClick={() => handleFinancialInfo(false)}
              disabled={Boolean(busy)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Extract Rule-Based (Offline)
            </button>
          </div>

          {financialInfo?.fields && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Financial Field</th>
                    <th className="px-4 py-3">Value</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Source Page</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Object.entries(financialInfo.fields).map(([key, info]) => (
                    <tr key={key}>
                      <td className="px-4 py-2.5 font-medium text-slate-900 capitalize">
                        {key.replace(/_/g, " ")}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800">{info.value}</td>
                      <td className="px-4 py-2.5">
                        {info.is_zero ? (
                          <Badge variant="green">Explicit Zero</Badge>
                        ) : info.value === "Not found" ? (
                          <Badge variant="slate">Not found</Badge>
                        ) : (
                          <Badge variant="blue">Found</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{info.source || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Accessible Text-to-Speech Reader */}
      {activeTab === "tts" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handlePrepareTTS("original")}
              disabled={Boolean(busy)}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                ttsMode === "original" && ttsData
                  ? "bg-brand-600 text-white"
                  : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              Load Original Document Audio
            </button>
            <button
              type="button"
              onClick={() => handlePrepareTTS("translated")}
              disabled={Boolean(busy)}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                ttsMode === "translated" && ttsData
                  ? "bg-brand-600 text-white"
                  : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              Load {selectedLanguageObj.name} Translated Audio
            </button>
          </div>
          {ttsData ? (
            <TTSPlayer
              ttsData={ttsData}
              title={`Reading Assistant (${ttsMode === "translated" ? selectedLanguageObj.name : "Original Language"})`}
            />
          ) : (
            <p className="text-sm text-slate-500">
              Choose original or translated mode above to prepare accessible Text-to-Speech playback with live highlighting.
            </p>
          )}
        </div>
      )}

      {/* Tab 4: Financial Term Explainer */}
      {activeTab === "terms" && (
        <div className="space-y-4">
          <form onSubmit={handleExplainTerm} className="flex flex-wrap gap-2">
            <label htmlFor="term-input" className="sr-only">Financial term</label>
            <input
              id="term-input"
              type="text"
              value={termInput}
              onChange={(e) => setTermInput(e.target.value)}
              placeholder="e.g., APR, Principal, EMI, Tenure, Late Fee..."
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={Boolean(busy) || !termInput.trim()}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Explain in {selectedLanguageObj.name}
            </button>
          </form>
          {termResult && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 shadow-sm text-sm">
              <h3 className="text-base font-bold text-slate-900">{termResult.term}</h3>
              <p className="text-slate-800">{termResult.simple_explanation}</p>
              {termResult.simple_example && (
                <p className="rounded-lg bg-slate-50 p-3 text-slate-700">
                  <strong>Example:</strong> {termResult.simple_example}
                </p>
              )}
              {termResult.why_it_matters && (
                <p className="text-xs text-slate-500">{termResult.why_it_matters}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Summary History */}
      {activeTab === "history" && (
        <div className="space-y-3">
          {summaryHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No saved summary history yet for this document.</p>
          ) : (
            summaryHistory.map((item) => (
              <div key={item.summary_id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
                <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500 mb-2">
                  <span>Model: {item.model}</span>
                  <span>{item.created_at ? new Date(item.created_at).toLocaleString() : ""}</span>
                </div>
                <p className="text-slate-800">{item.summary?.simple_summary}</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
