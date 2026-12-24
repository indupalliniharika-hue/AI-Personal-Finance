import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  GitCompareArrows,
  Globe,
  HeartPulse,
  Languages,
  Lock,
  Menu,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Volume2,
  Wallet,
  X,
  AlertCircle,
  Clock,
  FileCheck2,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

const CORE_LANGUAGE_CARDS = [
  { code: "en", name: "English", native: "English", voiceNote: "Neural Voice" },
  { code: "te", name: "Telugu", native: "తెలుగు", voiceNote: "Neural Voice" },
  { code: "hi", name: "Hindi", native: "हिन्दी", voiceNote: "Neural Voice" },
  { code: "ta", name: "Tamil", native: "தமிழ்", voiceNote: "Neural Voice" },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", voiceNote: "Neural Voice" },
  { code: "ml", name: "Malayalam", native: "മലയാളം", voiceNote: "Neural Voice" },
  { code: "bn", name: "Bengali", native: "বাংলা", voiceNote: "Neural Voice" },
  { code: "mr", name: "Marathi", native: "मराठी", voiceNote: "Neural Voice" },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", voiceNote: "Neural Voice" },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", voiceNote: "Voice Ready" },
  { code: "ur", name: "Urdu", native: "اردو", voiceNote: "Neural Voice" },
];

const PROBLEMS = [
  {
    icon: BookOpen,
    problemTitle: "Complex Financial Terminology",
    problemDesc:
      "Terms like APR, principal, amortization, and penal charges make loan agreements and statements hard for everyday readers to follow.",
    solutionTitle: "Plain-Language Explanations",
    solutionDesc:
      "Our AI rewrites dense financial jargon into short, everyday sentences with simple illustrative examples.",
  },
  {
    icon: Clock,
    problemTitle: "Hidden Charges & Missed Deadlines",
    problemDesc:
      "Processing fees, late-payment penalties, renewal dates, and payment due dates are often buried deep in multi-page PDFs.",
    solutionTitle: "Structured Extraction & Reminders",
    solutionDesc:
      "Automatically highlights amounts, rates, EMIs, fees, penalties, and due dates — with source page references.",
  },
  {
    icon: Languages,
    problemTitle: "Language & Reading Barriers",
    problemDesc:
      "Most bank and loan documents are issued only in English, leaving millions of people struggling to read or verify their terms.",
    solutionTitle: "Multilingual Text & Voice",
    solutionDesc:
      "Translate explanations into Telugu, Hindi, Tamil, Kannada, Malayalam, and more — then listen with natural speech playback.",
  },
];

const FEATURES = [
  {
    title: "AI Document Summarization",
    desc: "Turn lengthy loan agreements, bank statements, and policies into concise simple-words or detailed summaries.",
    icon: Sparkles,
    to: "/documents",
    accent: "bg-teal-50 text-teal-700 ring-teal-200/70",
  },
  {
    title: "Multilingual Translation",
    desc: "Translate extracted documents and explanations across 20+ languages while preserving exact figures and dates.",
    icon: Globe,
    to: "/documents",
    accent: "bg-indigo-50 text-indigo-700 ring-indigo-200/70",
  },
  {
    title: "Voice-Based Explanation",
    desc: "Listen to explanations aloud with play, pause, resume, speed control, section replay, and live text highlighting.",
    icon: Volume2,
    to: "/documents",
    accent: "bg-navy-50 text-navy-700 ring-navy-200/70",
  },
  {
    title: "Financial Information Extraction",
    desc: "Detect 12 key fields including principal, APR, EMI, tenure, fees, penalties, dates, and total payable amount.",
    icon: FileSearch,
    to: "/documents",
    accent: "bg-sky-50 text-sky-700 ring-sky-200/70",
  },
  {
    title: "Ask Questions Using AI",
    desc: "Chat across one or multiple documents via FAISS vector search with grounded answers and page citations.",
    icon: MessageSquare,
    to: "/chat",
    accent: "bg-purple-50 text-purple-700 ring-purple-200/70",
  },
  {
    title: "Compare Financial Documents",
    desc: "Spot common values, rate differences, unique charges, and missing fields side by side before you sign.",
    icon: GitCompareArrows,
    to: "/compare",
    accent: "bg-teal-50 text-teal-700 ring-teal-200/70",
  },
  {
    title: "Personal Budget Planner",
    desc: "Organize recurring income, expenses, and obligations separately from one-time fees with 50/30/20 guidance.",
    icon: Wallet,
    to: "/budget",
    accent: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  },
  {
    title: "Financial Health Score",
    desc: "View an explainable 0–100 educational overview that dynamically excludes missing fields instead of penalizing you.",
    icon: HeartPulse,
    to: "/health-score",
    accent: "bg-rose-50 text-rose-700 ring-rose-200/70",
  },
  {
    title: "Downloadable PDF Reports",
    desc: "Export structured, multi-page ReportLab summaries with key figures, missing items, and source page notes.",
    icon: Download,
    to: "/documents",
    accent: "bg-navy-50 text-navy-700 ring-navy-200/70",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Upload your financial document",
    desc: "Add a PDF, DOCX, JPG, JPEG, or PNG file (up to 10 MB). Scanned PDFs support OCR when Tesseract is installed.",
    icon: UploadCloud,
  },
  {
    step: "02",
    title: "Select your preferred language",
    desc: "Pick English, Telugu, Hindi, Tamil, Kannada, Malayalam, or any supported language — change anytime without re-uploading.",
    icon: Languages,
  },
  {
    step: "03",
    title: "Get a simple AI explanation",
    desc: "Choose Simple Words or Detailed style to uncover amounts, rates, EMIs, fees, penalties, and missing details.",
    icon: Bot,
  },
  {
    step: "04",
    title: "Listen, ask questions, and download",
    desc: "Play voice guidance aloud, ask grounded follow-up questions, compare offers, or download a formatted PDF report.",
    icon: Volume2,
  },
];

const PRIVACY_ITEMS = [
  {
    icon: FileCheck2,
    title: "Validated File Handling",
    desc: "Only PDF, DOCX, JPG, JPEG, and PNG files up to 10 MB are accepted. Files are stored under generated UUID names with path-traversal checks.",
  },
  {
    icon: Lock,
    title: "Server-Side API Credentials",
    desc: "Your Groq API key and MongoDB Atlas URI remain strictly inside backend environment variables and are never exposed in frontend code.",
  },
  {
    icon: Trash2,
    title: "Clean Document Deletion",
    desc: "Deleting a document removes the uploaded file, its local FAISS vector index, and its matching MongoDB document and summary records.",
  },
  {
    icon: ShieldCheck,
    title: "Honest AI Grounding",
    desc: "Explanations distinguish confirmed facts, explicit zero values, and missing data so financial figures are never fabricated.",
  },
];

function WaveformBars({ colorClass = "bg-teal-400", bars = 14, heightClass = "h-7" }) {
  const heights = [45, 78, 60, 95, 52, 85, 100, 62, 88, 50, 76, 92, 58, 70];
  return (
    <div className={`flex items-center gap-[3px] ${heightClass}`} aria-hidden="true">
      {Array.from({ length: bars }).map((_, idx) => (
        <span
          key={idx}
          className={`w-[3px] rounded-full ${colorClass} animate-wave-bar`}
          style={{
            height: `${heights[idx % heights.length]}%`,
            animationDelay: `${(idx * 90) % 700}ms`,
          }}
        />
      ))}
    </div>
  );
}

export default function HomePage() {
  const { languages, preferredLanguage, setPreferredLanguage } = useLanguage();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const langCards = useMemo(() => {
    const byCode = new Map(languages.map((l) => [l.code, l]));
    return CORE_LANGUAGE_CARDS.map((card) => {
      const apiLang = byCode.get(card.code);
      return {
        ...card,
        ttsSupported: apiLang ? apiLang.tts_supported !== false : true,
      };
    });
  }, [languages]);

  return (
    <div className="min-h-screen bg-white text-slate-900 overflow-x-clip">
      <a href="#hero-main" className="skip-link">
        Skip to main content
      </a>

      {/* Top Glassmorphism Navbar */}
      <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 via-teal-600 to-purple-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <span className="text-sm font-extrabold tracking-tight text-navy-900 block">
                FinExplainer AI
              </span>
              <span className="text-[10px] font-medium text-teal-700 block">
                Multilingual Finance Guide
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600" aria-label="Landing navigation">
            <a href="#features" className="hover:text-navy-900 transition-colors">
              Features
            </a>
            <a href="#languages" className="hover:text-navy-900 transition-colors">
              Languages
            </a>
            <a href="#how-it-works" className="hover:text-navy-900 transition-colors">
              How It Works
            </a>
            <a href="#privacy" className="hover:text-navy-900 transition-colors">
              Privacy
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <div className="relative flex items-center">
              <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              <label htmlFor="landing-lang-select" className="sr-only">
                Preferred explanation language
              </label>
              <select
                id="landing-lang-select"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.native_name})
                  </option>
                ))}
              </select>
            </div>
            <Link
              to="/dashboard"
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 transition-colors"
            >
              Dashboard
            </Link>
            <Link
              to="/documents"
              className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 shadow-sm transition-colors"
            >
              Upload Document
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="md:hidden rounded-lg p-2 text-slate-700 hover:bg-slate-100"
            aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileNavOpen}
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-3 shadow-lg">
            <div className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              <a href="#features" onClick={() => setMobileNavOpen(false)} className="py-1.5">Features</a>
              <a href="#languages" onClick={() => setMobileNavOpen(false)} className="py-1.5">Languages</a>
              <a href="#how-it-works" onClick={() => setMobileNavOpen(false)} className="py-1.5">How It Works</a>
              <a href="#privacy" onClick={() => setMobileNavOpen(false)} className="py-1.5">Privacy</a>
            </div>
            <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
              <Link
                to="/dashboard"
                className="w-full text-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy-900"
              >
                Open Dashboard
              </Link>
              <Link
                to="/documents"
                className="w-full text-center rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white"
              >
                Upload Your Document
              </Link>
            </div>
          </div>
        )}
      </header>

      <main id="hero-main">
        {/* 2. HERO SECTION */}
        <section className="relative overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white">
          {/* Subtle decorative ambient glows */}
          <div
            className="pointer-events-none absolute -top-24 left-1/4 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-24 right-0 h-96 w-96 rounded-full bg-purple-600/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)",
              backgroundSize: "32px 32px",
            }}
            aria-hidden="true"
          />

          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2 lg:px-8">
            {/* Left Copy */}
            <div className="max-w-xl animate-fade-in">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-teal-200 ring-1 ring-white/15 backdrop-blur-sm mb-6">
                <Sparkles className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
                AI-Powered Multilingual Financial Assistant
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight leading-[1.12] sm:text-5xl lg:text-[3.4rem]">
                Understand Your Financial Documents.{" "}
                <span className="bg-gradient-to-r from-teal-300 via-teal-200 to-purple-300 bg-clip-text text-transparent">
                  In Your Own Language.
                </span>
              </h1>

              <p className="mt-5 text-base sm:text-lg leading-relaxed text-slate-300">
                An AI-powered financial assistant that transforms complex financial documents into simple explanations, helpful insights, and natural voice guidance.
              </p>

              <div className="mt-8 flex flex-wrap gap-3.5">
                <Link
                  to="/documents"
                  className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-teal-400 to-teal-500 px-6 py-3.5 text-sm font-extrabold text-navy-950 shadow-lg shadow-teal-500/20 hover:from-teal-300 hover:to-teal-400 transition-all"
                >
                  <UploadCloud className="h-5 w-5" aria-hidden="true" />
                  Upload Your Document
                </Link>
                <a
                  href="#features"
                  className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-6 py-3.5 text-sm font-semibold text-white ring-1 ring-white/20 backdrop-blur-sm hover:bg-white/15 transition-all"
                >
                  Explore Features
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300/90">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                  PDF, DOCX &amp; Images
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                  11 Indian &amp; Global Languages
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                  Natural Voice Read-Aloud
                </span>
              </div>
            </div>

            {/* Right Visual Composition (Illustrative Product Preview) */}
            <div className="relative mx-auto w-full max-w-lg lg:max-w-none" aria-label="Illustrative preview of document analysis, multilingual translation, and voice explanation">
              {/* Main Glassmorphic Document Preview Card */}
              <div className="relative rounded-3xl border border-white/15 bg-white/10 p-5 sm:p-6 shadow-2xl backdrop-blur-xl">
                <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-400/20 text-teal-300 ring-1 ring-teal-300/30">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white">Loan_Agreement_Preview.pdf</p>
                      <p className="text-[11px] text-slate-300">Illustrative UI preview</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-teal-400/20 px-2.5 py-0.5 text-[10px] font-bold text-teal-200 ring-1 ring-teal-300/30">
                    AI Explained
                  </span>
                </div>

                {/* Extracted Preview Lines */}
                <div className="mt-4 space-y-2.5">
                  <div className="rounded-2xl bg-navy-950/60 p-3.5 ring-1 ring-white/10">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-teal-300 mb-1">
                      Simple Explanation
                    </p>
                    <p className="text-xs leading-relaxed text-slate-100">
                      Detected principal, interest rate, monthly EMI, fees, and payment due date are organized clearly with page references — missing fields are flagged honestly.
                    </p>
                  </div>

                  {/* Mini Insight Chips */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-white/10 p-2.5 text-center ring-1 ring-white/10">
                      <p className="text-[10px] text-slate-300">Fields</p>
                      <p className="text-sm font-bold text-white mt-0.5">12</p>
                    </div>
                    <div className="rounded-xl bg-white/10 p-2.5 text-center ring-1 ring-white/10">
                      <p className="text-[10px] text-slate-300">Sources</p>
                      <p className="text-sm font-bold text-teal-300 mt-0.5">Page Cited</p>
                    </div>
                    <div className="rounded-xl bg-white/10 p-2.5 text-center ring-1 ring-white/10">
                      <p className="text-[10px] text-slate-300">Missing</p>
                      <p className="text-sm font-bold text-purple-300 mt-0.5">Flagged</p>
                    </div>
                  </div>

                  {/* Audio Voice Waveform Card */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-teal-500/20 to-purple-500/20 px-4 py-3 ring-1 ring-white/15">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-400 text-navy-950 shadow-sm">
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-white">Voice Guidance</p>
                        <p className="text-[10px] text-teal-200">Natural Neural Speech</p>
                      </div>
                    </div>
                    <WaveformBars colorClass="bg-teal-300" bars={12} heightClass="h-6" />
                  </div>
                </div>
              </div>

              {/* Floating Language Translation Cards */}
              <div className="animate-float hidden sm:flex items-center gap-2 rounded-2xl border border-white/20 bg-white/95 px-3.5 py-2 text-xs font-bold text-navy-900 shadow-xl absolute -top-5 -left-5">
                <span className="h-2 w-2 rounded-full bg-teal-500" aria-hidden="true" />
                English → తెలుగు
              </div>
              <div className="animate-float-delayed hidden sm:flex items-center gap-2 rounded-2xl border border-purple-200 bg-white/95 px-3.5 py-2 text-xs font-bold text-navy-900 shadow-xl absolute -bottom-4 -right-3">
                <Bot className="h-4 w-4 text-purple-600" aria-hidden="true" />
                हिंदी · सरल भाषा
              </div>
              <div className="animate-float hidden sm:flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/95 px-3 py-1.5 text-[11px] font-bold text-teal-800 shadow-lg absolute top-1/2 -right-5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                AI Ready
              </div>
            </div>
          </div>
        </section>

        {/* 3. PROBLEM & SOLUTION SECTION */}
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center rounded-full bg-purple-50 px-3 py-1 text-xs font-bold text-purple-700 ring-1 ring-purple-200/70">
              Why FinExplainer AI
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              Financial Documents Shouldn't Be Difficult to Understand.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600">
              Everyday borrowers and families deserve clear answers before agreeing to financial terms.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {PROBLEMS.map(({ icon: Icon, problemTitle, problemDesc, solutionTitle, solutionDesc }) => (
              <div
                key={problemTitle}
                className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card transition-all hover:shadow-card-hover"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-rose-600">
                  The Challenge
                </p>
                <h3 className="mt-1 text-base font-bold text-navy-900">{problemTitle}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{problemDesc}</p>

                <div className="mt-5 pt-4 border-t border-slate-100">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    How Our AI Helps
                  </p>
                  <p className="mt-1 text-sm font-semibold text-navy-900">{solutionTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{solutionDesc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. KEY FEATURES SECTION */}
        <section id="features" className="scroll-mt-20 bg-slate-50/80 border-y border-slate-200/70 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700 ring-1 ring-teal-200/70">
                Complete Platform
              </span>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
                Everything You Need to Understand Your Finances
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-600">
                Every feature is connected to your live FastAPI backend, FAISS vector store, Groq AI, and MongoDB Atlas.
              </p>
            </div>

            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ title, desc, icon: Icon, to, accent }) => (
                <Link
                  key={title}
                  to={to}
                  className="group rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card transition-all duration-200 hover:-translate-y-1 hover:border-teal-300 hover:shadow-card-hover"
                >
                  <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ring-1 ${accent}`}>
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-navy-900 group-hover:text-teal-700 transition-colors">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{desc}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                    Open tool <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 5. MULTILINGUAL ACCESSIBILITY SECTION */}
        <section id="languages" className="scroll-mt-20 relative overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-purple-950 py-20 text-white">
          <div className="pointer-events-none absolute -right-24 top-12 h-80 w-80 rounded-full bg-teal-400/15 blur-3xl" aria-hidden="true" />
          <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              {/* Left Explanation & Voice Assistant Illustration */}
              <div className="lg:col-span-5 space-y-6">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-teal-200 ring-1 ring-white/15">
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Inclusive Accessibility
                </span>
                <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                  Your Language. Your Understanding.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed text-slate-200/90">
                  Upload a financial document and understand it in a language you are comfortable with. Listen to simple explanations instead of struggling with difficult financial terminology.
                </p>

                {/* AI Voice Assistant Visual Card */}
                <div className="rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-lg">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-purple-400 text-navy-950 shadow-md">
                      <Volume2 className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-white">AI Voice Explanation</p>
                      <p className="text-xs text-teal-200">
                        Play · Pause · Speed · Section Replay
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between rounded-xl bg-navy-950/60 px-4 py-3 ring-1 ring-white/10">
                    <span className="text-xs font-semibold text-teal-300">తెలుగు · हिन्दी · EN</span>
                    <WaveformBars colorClass="bg-gradient-to-t from-teal-400 to-purple-300" bars={14} heightClass="h-8" />
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-slate-300 flex items-start gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
                    Voice availability depends on the selected language. Unsupported languages display a clear notice rather than substituting an English voice.
                  </p>
                </div>

                <Link
                  to="/documents"
                  className="inline-flex items-center gap-2 rounded-xl bg-teal-400 px-5 py-3 text-sm font-extrabold text-navy-950 hover:bg-teal-300 transition-colors"
                >
                  Try Voice Explanation
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>

              {/* Right Language Cards Grid */}
              <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {langCards.map((lang) => {
                  const selected = preferredLanguage === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => setPreferredLanguage(lang.code)}
                      className={`text-left rounded-2xl border p-4 transition-all backdrop-blur-sm ${
                        selected
                          ? "border-teal-300 bg-teal-400/20 ring-1 ring-teal-300/60 shadow-lg"
                          : "border-white/15 bg-white/5 hover:bg-white/10 hover:border-white/30"
                      }`}
                    >
                      <p className="text-lg font-bold text-white leading-snug">{lang.native}</p>
                      <p className="text-xs font-medium text-slate-300 mt-0.5">{lang.name}</p>
                      <span className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                        <Volume2 className="h-3 w-3" aria-hidden="true" />
                        {lang.ttsSupported ? lang.voiceNote : "Text Only"}
                      </span>
                    </button>
                  );
                })}
                <div className="flex flex-col justify-center rounded-2xl border border-dashed border-white/25 bg-white/5 p-4 text-center">
                  <p className="text-xs font-bold text-teal-200">+ More Languages</p>
                  <p className="mt-1 text-[11px] text-slate-300">
                    21 languages available for AI translation
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6. HOW IT WORKS SECTION */}
        <section id="how-it-works" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center rounded-full bg-navy-50 px-3 py-1 text-xs font-bold text-navy-800 ring-1 ring-navy-100">
              Simple 4-Step Flow
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              How It Works
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600">
              Designed to be easy to follow, even if you prefer listening over reading.
            </p>
          </div>

          <div className="mt-14 relative grid gap-8 lg:grid-cols-4">
            {/* Horizontal connector line (desktop only) */}
            <div
              className="hidden lg:block pointer-events-none absolute top-9 left-12 right-12 h-0.5 bg-gradient-to-r from-navy-200 via-teal-300 to-purple-200"
              aria-hidden="true"
            />
            {STEPS.map(({ step, title, desc, icon: Icon }) => (
              <div key={step} className="relative flex flex-col items-start lg:items-center lg:text-center">
                <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-teal-600 text-white shadow-md ring-4 ring-white">
                  <Icon className="h-7 w-7" aria-hidden="true" />
                  <span className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-purple-600 text-[10px] font-extrabold text-white shadow-sm">
                    {step}
                  </span>
                </div>
                <h3 className="mt-5 text-base font-bold text-navy-900">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 7. TRUST & PRIVACY SECTION */}
        <section id="privacy" className="scroll-mt-20 bg-slate-50 border-t border-slate-200/70 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-3 py-1 text-xs font-bold text-navy-800 ring-1 ring-navy-100">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                Transparent Practices
              </span>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
                Your Financial Information Deserves Care.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-600">
                Here are the exact safeguards currently implemented in this application.
              </p>
            </div>

            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {PRIVACY_ITEMS.map(({ icon: Icon, title, desc }) => (
                <div
                  key={title}
                  className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-100">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-sm font-bold text-navy-900">{title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{desc}</p>
                </div>
              ))}
            </div>

            <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 sm:p-5 text-xs sm:text-sm text-amber-950 flex items-start gap-3">
              <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>Important reminder:</strong> Authenticated accounts isolate your documents, summaries, chat history, and budget data inside your own account. Please note that document text is sent to the configured AI provider (and TTS service when listening), so upload only documents you are comfortable processing through this service. All explanations and scores are for educational understanding only — not legal, tax, credit, or investment advice.
              </p>
            </div>
          </div>
        </section>

        {/* 8. FINAL CALL-TO-ACTION */}
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-teal-700 px-6 py-14 text-center text-white shadow-2xl sm:px-12">
            <div className="pointer-events-none absolute -left-16 -bottom-16 h-64 w-64 rounded-full bg-purple-500/25 blur-3xl" aria-hidden="true" />
            <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-teal-400/20 blur-3xl" aria-hidden="true" />
            <div className="relative mx-auto max-w-2xl">
              <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                Make Your Financial Documents Easier to Understand.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-200">
                Upload a document, choose your preferred language, and get clear AI explanations you can read or listen to right away.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link
                  to="/documents"
                  className="inline-flex items-center gap-2 rounded-2xl bg-teal-400 px-7 py-3.5 text-sm font-extrabold text-navy-950 shadow-lg hover:bg-teal-300 transition-colors"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/dashboard"
                  className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-6 py-3.5 text-sm font-semibold text-white ring-1 ring-white/25 hover:bg-white/20 transition-colors"
                >
                  Go to Dashboard
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 9. FOOTER */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-sm">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-navy-900 to-teal-600 text-white">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-extrabold text-navy-900">
                AI Personal Finance Document Explainer
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Plain-language financial document analysis, multilingual explanations, and natural voice guidance. Educational use only.
            </p>
          </div>

          <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-slate-600" aria-label="Footer navigation">
            <Link to="/" className="hover:text-navy-900">Home</Link>
            <a href="#features" className="hover:text-navy-900">Features</a>
            <a href="#how-it-works" className="hover:text-navy-900">How It Works</a>
            <Link to="/dashboard" className="hover:text-navy-900">Dashboard</Link>
            <Link to="/documents" className="hover:text-navy-900">Documents</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
