import React, { useEffect, useRef, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Send, MessageSquare, FileText, Globe, Trash2, Sparkles, User, Volume2, Square, Loader2 } from "lucide-react";
import {
  askQuestion,
  clearChatHistory,
  fetchChatHistory,
  fetchDocuments,
  getApiErrorMessage,
  synthesizeSpeech,
} from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { AlertBanner, Badge, ConfirmDialog, EmptyState, LoadingSpinner } from "../components/UI";

const EXAMPLE_QUESTIONS = [
  "What is my monthly EMI?",
  "What are the additional charges or penalties?",
  "Explain my loan agreement in simple language.",
  "What are the payment due dates mentioned?",
];

export default function ChatPage() {
  const [searchParams] = useSearchParams();
  const { languages, preferredLanguage, setPreferredLanguage, selectedLanguageObj } = useLanguage();
  const { notify } = useToast();

  const [docs, setDocs] = useState([]);
  const [primaryDoc, setPrimaryDoc] = useState("");
  const [extraDocs, setExtraDocs] = useState([]);
  const [question, setQuestion] = useState("");
  const [matchQuestionLang, setMatchQuestionLang] = useState(false);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [playingMsgId, setPlayingMsgId] = useState(null);
  const [loadingMsgId, setLoadingMsgId] = useState(null);
  const chatAudioRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => {
    return () => {
      if (chatAudioRef.current) {
        chatAudioRef.current.pause();
        if (chatAudioRef.current.src) URL.revokeObjectURL(chatAudioRef.current.src);
      }
    };
  }, []);

  const handleToggleSpeak = async (msg) => {
    if (playingMsgId === msg.message_id) {
      chatAudioRef.current?.pause();
      setPlayingMsgId(null);
      return;
    }
    if (chatAudioRef.current) {
      chatAudioRef.current.pause();
      if (chatAudioRef.current.src) URL.revokeObjectURL(chatAudioRef.current.src);
    }
    setLoadingMsgId(msg.message_id);
    setPlayingMsgId(null);
    setError("");
    try {
      const res = await synthesizeSpeech({
        text: msg.answer,
        language: msg.language_code || preferredLanguage || "en",
        speed: 1.0,
      });
      const url = URL.createObjectURL(res.blob);
      const audio = new Audio(url);
      chatAudioRef.current = audio;
      audio.onended = () => {
        setPlayingMsgId(null);
        URL.revokeObjectURL(url);
      };
      await audio.play();
      setPlayingMsgId(msg.message_id);
    } catch (err) {
      let emsg = getApiErrorMessage(err, "Could not play audio for this response.");
      if (err?.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed?.detail) emsg = String(parsed.detail);
        } catch {}
      }
      setError(emsg);
      notify({ type: "error", title: "Voice Playback Failed", message: emsg });
    } finally {
      setLoadingMsgId(null);
    }
  };

  useEffect(() => {
    const requestedDoc = searchParams.get("doc");
    fetchDocuments()
      .then((res) => {
        const list = res.documents || [];
        setDocs(list);
        if (requestedDoc && list.some((d) => d.saved_filename === requestedDoc)) {
          setPrimaryDoc(requestedDoc);
        } else if (list.length > 0) {
          setPrimaryDoc(list[0].saved_filename);
        }
      })
      .catch((err) => setError(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [searchParams]);

  useEffect(() => {
    if (!primaryDoc) return;
    fetchChatHistory(primaryDoc)
      .then((res) => {
        setMessages(Array.isArray(res?.messages) ? res.messages : []);
      })
      .catch(() => setMessages([]));
  }, [primaryDoc]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const toggleExtraDoc = (name) => {
    setExtraDocs((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleAsk = async (e) => {
    e?.preventDefault();
    if (!primaryDoc || !question.trim()) return;
    const q = question.trim();
    setSending(true);
    setError("");
    setQuestion("");

    try {
      const res = await askQuestion(primaryDoc, {
        question: q,
        topK: 4,
        additionalFilenames: extraDocs.filter((x) => x !== primaryDoc),
        responseLanguage: matchQuestionLang ? null : preferredLanguage,
      });
      setMessages((prev) => [
        ...prev,
        {
          message_id: `local-${Date.now()}`,
          question: q,
          answer: res.answer,
          answer_found: res.answer_found,
          language_code: res.response_language?.code || preferredLanguage,
          sources: res.sources || [],
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      setQuestion(q);
      notify({ type: "error", title: "Chat Request Failed", message: msg });
    } finally {
      setSending(false);
    }
  };

  const handleClearConversation = async () => {
    setConfirmClear(false);
    if (!primaryDoc) return;
    try {
      await clearChatHistory(primaryDoc);
      setMessages([]);
      notify({ type: "success", title: "Conversation Cleared", message: "Chat history deleted from MongoDB." });
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Could Not Clear History", message: msg });
    }
  };

  if (loading) return <LoadingSpinner label="Loading uploaded documents..." />;

  const docDisplayNames = Object.fromEntries(
    docs.map((d) => [d.saved_filename, d.original_filename || d.saved_filename])
  );
  const activeDocName = docDisplayNames[primaryDoc] || primaryDoc;
  const resolveSourceDisplayName = (source) => {
    const savedKey = source?.saved_filename || source?.filename || primaryDoc;
    const mappedFromDocs = docDisplayNames[savedKey];
    const orig = typeof source?.original_filename === "string" ? source.original_filename.trim() : "";
    if (orig && orig !== savedKey) return orig;
    if (mappedFromDocs && mappedFromDocs !== savedKey) return mappedFromDocs;
    return orig || mappedFromDocs || savedKey || activeDocName;
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Multilingual AI Chat</h1>
          <p className="text-sm text-slate-600">
            Ask questions grounded in your uploaded documents via FAISS vector search + Groq AI.
          </p>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}

      {docs.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No documents available for chat"
          description="Upload at least one PDF, DOCX, or image financial document to start asking questions."
          action={
            <Link
              to="/documents"
              className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              Upload Document
            </Link>
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-4">
          {/* Controls Sidebar */}
          <aside className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card space-y-4 h-fit">
            <div>
              <label htmlFor="primary-doc-select" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                Primary Document
              </label>
              <select
                id="primary-doc-select"
                value={primaryDoc}
                onChange={(e) => setPrimaryDoc(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-navy-900 focus:bg-white focus:border-teal-500"
              >
                {docs.map((d) => (
                  <option key={d.saved_filename} value={d.saved_filename}>
                    {d.original_filename}
                  </option>
                ))}
              </select>
            </div>

            {docs.length > 1 && (
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Multi-Document Search
                </p>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {docs
                    .filter((d) => d.saved_filename !== primaryDoc)
                    .map((d) => (
                      <label
                        key={d.saved_filename}
                        className="flex items-start gap-2 rounded-lg p-1.5 hover:bg-slate-50 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={extraDocs.includes(d.saved_filename)}
                          onChange={() => toggleExtraDoc(d.saved_filename)}
                          className="mt-0.5 accent-teal-600"
                        />
                        <span className="break-all">{d.original_filename}</span>
                      </label>
                    ))}
                </div>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3 space-y-2">
              <label htmlFor="chat-lang-select" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Response Language
              </label>
              <select
                id="chat-lang-select"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                disabled={matchQuestionLang}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 disabled:opacity-50"
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.native_name})
                  </option>
                ))}
              </select>
              <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={matchQuestionLang}
                  onChange={(e) => setMatchQuestionLang(e.target.checked)}
                  className="mt-0.5 accent-teal-600"
                />
                <span>Auto-match the language I type</span>
              </label>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Suggested Questions
              </p>
              <div className="space-y-1.5">
                {EXAMPLE_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="w-full text-left rounded-xl border border-slate-100 bg-slate-50 hover:border-teal-300 hover:bg-teal-50/50 px-3 py-2 text-xs text-slate-700 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* Main Chat Panel */}
          <section className="lg:col-span-3 flex flex-col rounded-2xl border border-slate-200/80 bg-white shadow-card overflow-hidden min-h-[540px]">
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 shrink-0">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-navy-900 truncate">{activeDocName}</p>
                  <p className="text-[11px] text-slate-500">
                    {extraDocs.length > 0 ? `+ ${extraDocs.length} additional doc(s)` : "Single document mode"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700">
                  <Globe className="h-3 w-3 text-teal-600" aria-hidden="true" />
                  {matchQuestionLang ? "Auto-match" : selectedLanguageObj.name}
                </span>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" /> Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 max-h-[480px]" aria-live="polite">
              {messages.length === 0 && !sending && (
                <div className="py-14 text-center max-w-md mx-auto">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
                    <MessageSquare className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h2 className="text-sm font-bold text-navy-900">Ask anything about your document</h2>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    Answers are strictly grounded in retrieved document excerpts with page citations. If a detail isn't in your file, I'll say so honestly.
                  </p>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.message_id} className="space-y-3 animate-fade-in">
                  {/* User Bubble */}
                  <div className="flex items-start justify-end gap-2.5">
                    <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-navy-900 px-4 py-2.5 text-sm text-white shadow-sm">
                      {m.question}
                    </div>
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                  </div>

                  {/* AI Bubble */}
                  <div className="flex items-start justify-start gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-navy-800 text-white">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                    <div className="max-w-[88%] rounded-2xl rounded-tl-sm border border-slate-200/80 bg-slate-50 px-4 py-3 text-sm text-slate-900 space-y-2.5">
                      <p className="whitespace-pre-wrap leading-relaxed">{m.answer}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={m.answer_found ? "teal" : "amber"}>
                          {m.answer_found ? "Grounded in document" : "Not found in document"}
                        </Badge>
                        {m.language_code && <Badge variant="navy">{m.language_code.toUpperCase()}</Badge>}
                        <button
                          type="button"
                          onClick={() => handleToggleSpeak(m)}
                          disabled={loadingMsgId === m.message_id}
                          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                          aria-label={playingMsgId === m.message_id ? "Stop reading reply" : "Listen to reply"}
                        >
                          {loadingMsgId === m.message_id ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : playingMsgId === m.message_id ? (
                            <Square className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-3 w-3" aria-hidden="true" />
                          )}
                          {playingMsgId === m.message_id ? "Stop" : "Listen"}
                        </button>
                      </div>
                      {m.sources?.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/80 text-[11px] text-slate-600 space-y-1">
                          <p className="font-bold text-slate-700">Referenced Sources</p>
                          {m.sources.map((s, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <FileText className="h-3 w-3 shrink-0 text-teal-600" aria-hidden="true" />
                              <span className="truncate">
                                <strong>{resolveSourceDisplayName(s)}</strong>{" "}
                                · {s.label} (relevance: {s.score})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              {/* Typing Indicator */}
              {sending && (
                <div className="flex items-start gap-2.5 animate-fade-in">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-navy-800 text-white">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-slate-50 px-4 py-3 flex items-center gap-1.5" role="status" aria-label="Generating answer">
                    <span className="h-2 w-2 rounded-full bg-teal-500 animate-bounce" style={{ animationDelay: "0ms" }} />
                    <span className="h-2 w-2 rounded-full bg-teal-500 animate-bounce" style={{ animationDelay: "120ms" }} />
                    <span className="h-2 w-2 rounded-full bg-teal-500 animate-bounce" style={{ animationDelay: "240ms" }} />
                    <span className="ml-2 text-xs text-slate-500">Searching documents...</span>
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form onSubmit={handleAsk} className="border-t border-slate-100 bg-white p-3.5 flex gap-2.5">
              <label htmlFor="chat-question-input" className="sr-only">Type your question</label>
              <input
                id="chat-question-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={`Ask in ${matchQuestionLang ? "any language" : selectedLanguageObj.name}...`}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                disabled={sending}
              />
              <button
                type="submit"
                disabled={sending || !question.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 transition-colors"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Send
              </button>
            </form>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Clear Chat History?"
        message={`This will permanently delete the saved conversation history for "${activeDocName}" from MongoDB.`}
        confirmLabel="Clear History"
        destructive
        onConfirm={handleClearConversation}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
