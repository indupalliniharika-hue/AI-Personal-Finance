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
  MessageSquare,
  AlertCircle,
  Banknote,
  Percent,
  CalendarDays,
  ShieldAlert,
  CheckCircle2,
} from "lucide-react";
import {
  detectDocumentLanguage,
  explainTerm,
  extractDocument,
  extractFinancialInfo,
  fetchDocumentDetails,
  fetchSummaryHistory,
  formatFileSize,
  getApiErrorMessage,
  getReportDownloadUrl,
  prepareExplanationSegments,
  prepareTTS,
  summarizeDocument,
  translateDocument,
} from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { AlertBanner, Badge, EmptyState, LoadingSpinner } from "../components/UI";
import TTSPlayer from "../components/TTSPlayer";
import VoiceExplanationPlayer from "../components/VoiceExplanationPlayer";

const COMMON_TERMS = ["APR", "EMI", "Principal", "Interest Rate", "Tenure", "Processing Fee", "Late Fee"];

export default function DocumentDetailPage() {
  const { filename } = useParams();
  const decodedName = decodeURIComponent(filename || "");
  const { languages, preferredLanguage, setPreferredLanguage, selectedLanguageObj } = useLanguage();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState("overview");
  const [explanationStyle, setExplanationStyle] = useState("simple"); // simple | detailed
  const [details, setDetails] = useState(null);
  const [extracted, setExtracted] = useState(null);
  const [detectedLang, setDetectedLang] = useState(null);
  const [translation, setTranslation] = useState(null);
  const [summary, setSummary] = useState(null);
  const [explanationAudio, setExplanationAudio] = useState(null);
  const [showVoicePlayer, setShowVoicePlayer] = useState(false);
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
    // Auto-detect original language on load (non-blocking)
    detectDocumentLanguage(decodedName)
      .then((lang) => {
        if (active && lang?.detection_status === "success") {
          setDetectedLang(lang);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [decodedName]);

  const runAction = async (label, fn, successMsg) => {
    setBusy(label);
    setError("");
    try {
      await fn();
      if (successMsg) notify({ type: "success", title: "Done", message: successMsg });
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Action Failed", message: msg });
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
      } else {
        notify({
          type: "success",
          title: "Text Extracted",
          message: `Detected language: ${lang.primary_language_name}.`,
        });
      }
    });

  const handleTranslate = () =>
    runAction(
      `Translating into ${selectedLanguageObj.name}...`,
      async () => {
        const res = await translateDocument(decodedName, preferredLanguage);
        setTranslation(res);
        if (res.translation_status === "ocr_not_supported") {
          setError(res.message);
        } else if (res.translation_status === "failed") {
          setError(res.message || "Translation failed.");
        }
      },
      `Translated document to ${selectedLanguageObj.name}.`
    );

  const handleSummarize = (styleOverride) => {
    const chosenStyle = styleOverride || explanationStyle;
    setExplanationStyle(chosenStyle);
    return runAction(
      chosenStyle === "simple"
        ? `Explaining in simple ${selectedLanguageObj.name} words...`
        : `Generating detailed ${selectedLanguageObj.name} explanation...`,
      async () => {
        const res = await summarizeDocument(decodedName, preferredLanguage, chosenStyle);
        if (res.summarization_status === "ocr_not_supported") {
          setError(res.message);
          return;
        }
        setSummary(res);
        setShowVoicePlayer(false);
        // Prepare real spoken sections right away (never fakes audio generation)
        try {
          const segResp = await prepareExplanationSegments(res.summary, preferredLanguage);
          setExplanationAudio(segResp);
        } catch {
          setExplanationAudio(null);
        }
        fetchSummaryHistory(decodedName)
          .then((h) => setSummaryHistory(h.summaries || []))
          .catch(() => {});
      },
      `${chosenStyle === "simple" ? "Simple" : "Detailed"} explanation ready in ${selectedLanguageObj.name}.`
    );
  };

  const handleListenToExplanation = async () => {
    if (!summary?.summary) return;
    if (!explanationAudio) {
      await runAction("Preparing audio explanation...", async () => {
        const segResp = await prepareExplanationSegments(
          summary.summary,
          summary.language?.code || preferredLanguage
        );
        setExplanationAudio(segResp);
        setShowVoicePlayer(true);
      });
      return;
    }
    setShowVoicePlayer(true);
  };

  const handleFinancialInfo = (useAi) =>
    runAction(
      useAi ? "Extracting financial fields (AI)..." : "Extracting financial fields (Rules)...",
      async () => {
        const res = await extractFinancialInfo(decodedName, useAi);
        setFinancialInfo(res);
      },
      "Financial fields extracted."
    );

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

  const handleExplainTerm = (termToExplain) => {
    const clean = (termToExplain || termInput).trim();
    if (!clean) return;
    setTermInput(clean);
    runAction(`Explaining "${clean}" in ${selectedLanguageObj.name}...`, async () => {
      const res = await explainTerm(
        clean,
        preferredLanguage,
        extracted?.extracted_text?.slice(0, 800) || ""
      );
      setTermResult(res);
    });
  };

  const tabs = [
    { id: "overview", label: "Explain & Listen", icon: Volume2 },
    { id: "fields", label: "Financial Fields", icon: FileSearch },
    { id: "tts", label: "Read Full Document", icon: Globe },
    { id: "terms", label: "Term Explainer", icon: BookOpen },
    { id: "history", label: `History (${summaryHistory.length})`, icon: History },
  ];

  const langVoiceAvailable = selectedLanguageObj?.tts_supported !== false;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            to="/documents"
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline mb-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Documents
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-navy-900 break-all">
            {details?.original_filename || decodedName}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {details?.file_type && <Badge variant="navy">{details.file_type}</Badge>}
            {details?.file_size_bytes && <span>{formatFileSize(details.file_size_bytes)}</span>}
            {detectedLang && (
              <Badge variant={detectedLang.reliable ? "blue" : "amber"}>
                Original Language: {detectedLang.primary_language_name}
              </Badge>
            )}
            <Badge variant={langVoiceAvailable ? "teal" : "amber"}>
              Selected: {selectedLanguageObj.name} ({selectedLanguageObj.native_name})
              {langVoiceAvailable ? " · 🔊 Voice Ready" : " · Text Only"}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to={`/chat?doc=${encodeURIComponent(decodedName)}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> Ask Questions
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
          </button>
          <a
            href={getReportDownloadUrl(decodedName, { useAi: true, language: preferredLanguage })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> PDF Report
          </a>
        </div>
      </div>

      {/* Voice-First 5-Step Guided Panel */}
      <section
        className="no-print rounded-2xl bg-gradient-to-br from-navy-900 via-navy-800 to-teal-700 p-5 sm:p-6 text-white shadow-card space-y-4"
        aria-label="Voice-first explanation guide"
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
            Voice-First Easy Guide
          </p>
          <p className="mt-1 text-sm sm:text-base text-slate-100 font-medium">
            Upload your financial document. Choose your language. Our AI will explain it and read it aloud for you.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-4 items-end">
          {/* Step 2: Language */}
          <div>
            <label
              htmlFor="detail-lang-select"
              className="text-[11px] font-bold uppercase tracking-wider text-teal-200 block mb-1.5"
            >
              Step 2 · Choose Language
            </label>
            <select
              id="detail-lang-select"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value)}
              className="w-full rounded-xl bg-white px-3 py-2.5 text-sm font-semibold text-navy-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.native_name})
                  {lang.tts_supported === false ? " — No Voice" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Step 3: Style */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-200 block mb-1.5">
              Step 3 · Explanation Style
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setExplanationStyle("simple")}
                className={`rounded-lg px-2.5 py-2 text-xs font-bold transition-all ${
                  explanationStyle === "simple"
                    ? "bg-white text-navy-900 shadow-sm"
                    : "text-slate-100 hover:bg-white/10"
                }`}
              >
                Simple Words
              </button>
              <button
                type="button"
                onClick={() => setExplanationStyle("detailed")}
                className={`rounded-lg px-2.5 py-2 text-xs font-bold transition-all ${
                  explanationStyle === "detailed"
                    ? "bg-white text-navy-900 shadow-sm"
                    : "text-slate-100 hover:bg-white/10"
                }`}
              >
                Detailed
              </button>
            </div>
          </div>

          {/* Step 4: Generate */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-200 block mb-1.5">
              Step 4 · Explain
            </span>
            <button
              type="button"
              onClick={() => handleSummarize(explanationStyle)}
              disabled={Boolean(busy)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-extrabold text-navy-950 hover:bg-teal-300 disabled:opacity-50 transition-colors shadow-sm"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {explanationStyle === "simple" ? "Explain in Simple Words" : "Generate Explanation"}
            </button>
          </div>

          {/* Step 5: Listen Now */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-200 block mb-1.5">
              Step 5 · Listen
            </span>
            <button
              type="button"
              onClick={handleListenToExplanation}
              disabled={!summary?.summary || Boolean(busy)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-navy-900 hover:bg-teal-50 disabled:opacity-45 transition-colors shadow-sm"
            >
              <Volume2 className="h-5 w-5 text-teal-600" aria-hidden="true" />
              Listen Now
            </button>
          </div>
        </div>

        <p className="text-[11px] text-teal-100/90 flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Step 1 complete: Document uploaded. You can switch languages anytime above without uploading again!
        </p>
      </section>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}
      {busy && <LoadingSpinner label={busy} />}

      {/* Tabs */}
      <div
        className="no-print flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1.5"
        role="tablist"
        aria-label="Document analysis tabs"
      >
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
              activeTab === id
                ? "bg-white text-navy-900 shadow-sm"
                : "text-slate-600 hover:text-navy-900"
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Explain & Listen */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="no-print flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExtractAndDetect}
              disabled={Boolean(busy)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:bg-slate-50 shadow-sm disabled:opacity-50"
            >
              Extract Original Text
            </button>
            <button
              type="button"
              onClick={handleTranslate}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-navy-200 bg-navy-50 px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-navy-100 shadow-sm disabled:opacity-50"
            >
              <Globe className="h-4 w-4 text-navy-700" aria-hidden="true" />
              Translate Full Text to {selectedLanguageObj.name}
            </button>
          </div>

          {/* Live Voice Explanation Player (appears prominently when Listen Now is clicked) */}
          {showVoicePlayer && explanationAudio?.sections?.length > 0 && (
            <VoiceExplanationPlayer
              sections={explanationAudio.sections}
              languageCode={explanationAudio.language?.code || preferredLanguage}
              languageName={explanationAudio.language?.name || selectedLanguageObj.name}
              ttsSupported={Boolean(explanationAudio.tts_supported)}
              ttsVoice={explanationAudio.tts_voice || ""}
              ttsEngine={explanationAudio.tts_engine || ""}
              title={`🔊 Listening in ${explanationAudio.language?.name || selectedLanguageObj.name}`}
              autoPlay
            />
          )}

          {summary?.summary && (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-navy-900">
                    {summary.explanation_style === "simple"
                      ? "Simple Words Explanation"
                      : "Detailed AI Explanation"}
                  </h2>
                  <Badge variant="teal">
                    {summary.language?.name || selectedLanguageObj.name}
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={handleListenToExplanation}
                  className="no-print inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-700 shadow-sm"
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  Listen to Explanation
                </button>
              </div>

              <p className="text-base text-slate-900 leading-relaxed bg-teal-50/50 rounded-xl p-4 border border-teal-100">
                {summary.summary.simple_summary}
              </p>

              {/* Visually distinct financial sections */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {[
                  { label: "Detected Amounts", items: summary.summary.amounts, icon: Banknote, cls: "border-emerald-100 bg-emerald-50/40" },
                  { label: "Interest Rates & APR", items: summary.summary.interest_rates, icon: Percent, cls: "border-navy-100 bg-navy-50/50" },
                  { label: "EMI Details", items: summary.summary.emi, icon: Banknote, cls: "border-teal-100 bg-teal-50/40" },
                  { label: "Fees & Charges", items: summary.summary.fees, icon: AlertCircle, cls: "border-amber-100 bg-amber-50/40" },
                  { label: "Penalties", items: summary.summary.penalties, icon: ShieldAlert, cls: "border-rose-100 bg-rose-50/40" },
                  { label: "Payment Dates", items: summary.summary.payment_dates, icon: CalendarDays, cls: "border-sky-100 bg-sky-50/40" },
                ].map(({ label, items, icon: Icon, cls }) => (
                  <div key={label} className={`rounded-xl border p-3.5 ${cls}`}>
                    <h4 className="font-bold text-navy-900 flex items-center gap-1.5 mb-2">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
                    </h4>
                    {items?.length ? (
                      <ul className="list-disc pl-4 space-y-1 text-slate-700 leading-relaxed">
                        {items.map((x, i) => <li key={i}>{x}</li>)}
                      </ul>
                    ) : (
                      <p className="text-slate-400 italic">Not found in the document.</p>
                    )}
                  </div>
                ))}
              </div>

              {summary.summary.financial_terms?.length > 0 && (
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Financial Terms Explained Simply
                  </h3>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {summary.summary.financial_terms.map((t, idx) => (
                      <div key={idx} className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
                        <p className="font-bold text-navy-900">{t.term}</p>
                        <p className="text-slate-600 mt-1 leading-relaxed">{t.explanation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.summary.missing_information?.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <h4 className="font-bold text-slate-700 mb-1">Missing or Unclear Information</h4>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                    {summary.summary.missing_information.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              )}
            </section>
          )}

          {translation?.pages?.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-navy-900">
                  Original vs {translation.target_language?.name} Translation
                </h2>
                {translation.translation_notes && (
                  <span className="text-xs text-amber-700">{translation.translation_notes}</span>
                )}
              </div>
              {translation.simplified_explanation && (
                <div className="rounded-xl bg-teal-50 p-3.5 text-sm text-navy-900 border border-teal-100">
                  <strong>Simple Explanation:</strong> {translation.simplified_explanation}
                </div>
              )}
              {translation.pages.map((p) => (
                <div key={p.page} className="grid gap-4 md:grid-cols-2 border-t border-slate-100 pt-4">
                  <div>
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Original — {p.label}
                    </h3>
                    <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-xs text-slate-800 font-sans leading-relaxed">
                      {p.original_text}
                    </pre>
                  </div>
                  <div>
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-teal-700 mb-1.5">
                      {translation.target_language?.name} — {p.label}
                    </h3>
                    <pre className="whitespace-pre-wrap rounded-xl bg-teal-50/40 p-3.5 text-xs text-slate-900 font-sans leading-relaxed border border-teal-100">
                      {p.translated_text}
                    </pre>
                  </div>
                </div>
              ))}
            </section>
          )}

          {!translation && extracted?.pages?.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card">
              <h2 className="text-base font-bold text-navy-900 mb-3">Extracted Document Text</h2>
              {extracted.pages.map((p) => (
                <div key={p.page} className="mb-4 last:mb-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-bold text-teal-700">{p.label}</span>
                    {p.ocr_used && <Badge variant="amber">OCR</Badge>}
                  </div>
                  <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-xs text-slate-800 font-sans leading-relaxed">
                    {p.text}
                  </pre>
                </div>
              ))}
            </section>
          )}

          {!summary && !translation && !extracted && !busy && (
            <EmptyState
              icon={Volume2}
              title="Ready to explain and read aloud"
              description="Use the Voice-First Easy Guide above: pick your language, choose Simple Words or Detailed, and click Explain — then click Listen Now."
            />
          )}
        </div>
      )}

      {/* Tab 2: Structured 12-Field Extraction */}
      {activeTab === "fields" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => handleFinancialInfo(true)}
              disabled={Boolean(busy)}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              Extract with Groq AI
            </button>
            <button
              type="button"
              onClick={() => handleFinancialInfo(false)}
              disabled={Boolean(busy)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Extract Rule-Based (Offline)
            </button>
          </div>

          {financialInfo?.fields ? (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto shadow-card">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Financial Field</th>
                    <th className="px-4 py-3">Extracted Value</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Source Page</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Object.entries(financialInfo.fields).map(([key, info]) => (
                    <tr key={key} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-navy-900 capitalize">
                        {key.replace(/_/g, " ")}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-800">{info.value}</td>
                      <td className="px-4 py-3">
                        {info.is_zero ? (
                          <Badge variant="green">Explicit Zero</Badge>
                        ) : info.value === "Not found" ? (
                          <Badge variant="slate">Not found</Badge>
                        ) : (
                          <Badge variant="teal">Found</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{info.source || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={FileSearch}
              title="No structured fields extracted yet"
              description="Extract principal, interest rate, APR, EMI, tenure, fees, penalties, dates, and total payable amount."
            />
          )}
        </div>
      )}

      {/* Tab 3: Read Full Document (Neural MP3) */}
      {activeTab === "tts" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => handlePrepareTTS("original")}
              disabled={Boolean(busy)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                ttsMode === "original" && ttsData
                  ? "bg-navy-900 text-white"
                  : "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              Read Original Document
            </button>
            <button
              type="button"
              onClick={() => handlePrepareTTS("translated")}
              disabled={Boolean(busy)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                ttsMode === "translated" && ttsData
                  ? "bg-teal-600 text-white"
                  : "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              Read in {selectedLanguageObj.name}
            </button>
          </div>
          {ttsData ? (
            <TTSPlayer
              ttsData={ttsData}
              title={`Full Document Audio — ${ttsMode === "translated" ? selectedLanguageObj.name : "Original Language"}`}
            />
          ) : (
            <EmptyState
              icon={Volume2}
              title="Full Document Audio Reader"
              description="Choose original or translated mode above to hear the complete document read aloud with neural voices."
            />
          )}
        </div>
      )}

      {/* Tab 4: Financial Term Explainer */}
      {activeTab === "terms" && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleExplainTerm();
            }}
            className="flex flex-wrap gap-2.5"
          >
            <label htmlFor="term-input" className="sr-only">Financial term</label>
            <input
              id="term-input"
              type="text"
              value={termInput}
              onChange={(e) => setTermInput(e.target.value)}
              placeholder="e.g., APR, Principal, EMI, Tenure, Late Fee..."
              className="flex-1 min-w-[220px] rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            />
            <button
              type="submit"
              disabled={Boolean(busy) || !termInput.trim()}
              className="rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              Explain in {selectedLanguageObj.name}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {COMMON_TERMS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => handleExplainTerm(t)}
                className="rounded-full bg-slate-100 hover:bg-teal-50 hover:text-teal-800 px-3 py-1 text-xs font-medium text-slate-700 transition-colors"
              >
                {t}
              </button>
            ))}
          </div>

          {termResult && (
            <div className="rounded-2xl border border-teal-200 bg-white p-5 space-y-3 shadow-card text-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-navy-900">{termResult.term}</h3>
                <Badge variant="teal">{termResult.language?.name}</Badge>
              </div>
              <p className="text-slate-800 leading-relaxed">{termResult.simple_explanation}</p>
              {termResult.simple_example && (
                <div className="rounded-xl bg-teal-50/60 border border-teal-100 p-3.5 text-slate-800 text-xs leading-relaxed">
                  <strong>Illustrative Example:</strong> {termResult.simple_example}
                </div>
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
            <EmptyState
              icon={History}
              title="No summary history yet"
              description="Generate a summary to save it with a timestamp in MongoDB Atlas."
            />
          ) : (
            summaryHistory.map((item) => (
              <div key={item.summary_id} className="rounded-2xl border border-slate-200 bg-white p-5 text-sm shadow-card">
                <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500 mb-2">
                  <Badge variant="navy">{item.model}</Badge>
                  <span>{item.created_at ? new Date(item.created_at).toLocaleString() : ""}</span>
                </div>
                <p className="text-slate-800 leading-relaxed">{item.summary?.simple_summary}</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
