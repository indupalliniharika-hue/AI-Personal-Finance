import React, { useEffect, useState } from "react";
import { Send, MessageSquare, FileText, Globe } from "lucide-react";
import {
  askQuestion,
  fetchChatHistory,
  fetchDocuments,
  getApiErrorMessage,
} from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { AlertBanner, Badge, LoadingSpinner } from "../components/UI";

const EXAMPLE_QUESTIONS = [
  "What is my monthly EMI?",
  "What are the additional charges?",
  "Explain my loan agreement in simple language.",
  "Explain the difference between principal and interest.",
];

export default function ChatPage() {
  const { preferredLanguage, selectedLanguageObj } = useLanguage();
  const [docs, setDocs] = useState([]);
  const [primaryDoc, setPrimaryDoc] = useState("");
  const [extraDocs, setExtraDocs] = useState([]);
  const [question, setQuestion] = useState("");
  const [matchQuestionLang, setMatchQuestionLang] = useState(false);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchDocuments()
      .then((res) => {
        const list = res.documents || [];
        setDocs(list);
        if (list.length > 0) setPrimaryDoc(list[0].saved_filename);
      })
      .catch((err) => setError(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!primaryDoc) return;
    fetchChatHistory(primaryDoc)
      .then((res) => setMessages(res.messages || []))
      .catch(() => setMessages([]));
  }, [primaryDoc]);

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
      setError(getApiErrorMessage(err));
      setQuestion(q);
    } finally {
      setSending(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading uploaded documents..." />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Multilingual AI Chat Assistant</h1>
        <p className="text-sm text-slate-600">
          Ask questions across one or multiple uploaded documents using FAISS + Groq RAG. Answers never fabricate missing facts.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}

      {docs.length === 0 ? (
        <AlertBanner type="info" message="Upload at least one financial document first to start chatting." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-4">
          {/* Document Selector */}
          <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4 h-fit">
            <div>
              <label htmlFor="primary-doc-select" className="text-xs font-semibold uppercase text-slate-500 block mb-1.5">
                Primary Document
              </label>
              <select
                id="primary-doc-select"
                value={primaryDoc}
                onChange={(e) => setPrimaryDoc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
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
                <p className="text-xs font-semibold uppercase text-slate-500 mb-1.5">
                  Include Additional Docs
                </p>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {docs
                    .filter((d) => d.saved_filename !== primaryDoc)
                    .map((d) => (
                      <label key={d.saved_filename} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={extraDocs.includes(d.saved_filename)}
                          onChange={() => toggleExtraDoc(d.saved_filename)}
                          className="mt-0.5 accent-brand-600"
                        />
                        <span className="break-all">{d.original_filename}</span>
                      </label>
                    ))}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer border-t border-slate-100 pt-3">
              <input
                type="checkbox"
                checked={matchQuestionLang}
                onChange={(e) => setMatchQuestionLang(e.target.checked)}
                className="mt-0.5 accent-brand-600"
              />
              <span>Auto-match the language I type (otherwise reply in {selectedLanguageObj.name})</span>
            </label>

            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold uppercase text-slate-500 mb-2">Example Questions</p>
              <div className="space-y-1.5">
                {EXAMPLE_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="w-full text-left rounded-lg bg-slate-50 hover:bg-brand-50 px-2.5 py-1.5 text-xs text-slate-700"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* Chat Thread */}
          <section className="lg:col-span-3 flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden min-h-[500px]">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                <MessageSquare className="h-4 w-4 text-brand-600" aria-hidden="true" />
                Grounded Document Q&A
              </span>
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                {matchQuestionLang ? "Match question language" : selectedLanguageObj.name}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 max-h-[460px]" aria-live="polite">
              {messages.length === 0 && (
                <p className="text-sm text-slate-500 text-center py-12">
                  Ask a question in English, Telugu, Hindi, Tamil, Kannada, Malayalam, or any supported language.
                </p>
              )}
              {messages.map((m) => (
                <div key={m.message_id} className="space-y-2">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-brand-600 px-4 py-2.5 text-sm text-white">
                      {m.question}
                    </div>
                  </div>
                  <div className="flex justify-start">
                    <div className="max-w-[90%] rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-sm text-slate-900 space-y-2">
                      <p className="whitespace-pre-wrap">{m.answer}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={m.answer_found ? "green" : "amber"}>
                          {m.answer_found ? "Grounded in document" : "Not found in document"}
                        </Badge>
                        {m.language_code && <Badge variant="blue">{m.language_code.toUpperCase()}</Badge>}
                      </div>
                      {m.sources?.length > 0 && (
                        <div className="pt-1 border-t border-slate-200 text-xs text-slate-600 space-y-1">
                          <p className="font-semibold">Sources:</p>
                          {m.sources.map((s, idx) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <FileText className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" aria-hidden="true" />
                              <span>
                                <strong>{s.filename || primaryDoc}</strong> · {s.label} (score: {s.score})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {sending && <LoadingSpinner label="Searching FAISS index and generating grounded answer..." />}
            </div>

            <form onSubmit={handleAsk} className="border-t border-slate-200 p-3 flex gap-2">
              <label htmlFor="chat-question-input" className="sr-only">Type your question</label>
              <input
                id="chat-question-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={`Ask in ${matchQuestionLang ? "any language" : selectedLanguageObj.name}...`}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                disabled={sending}
              />
              <button
                type="submit"
                disabled={sending || !question.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Ask
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
