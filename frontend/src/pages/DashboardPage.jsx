import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  TrendingUp,
  TrendingDown,
  PiggyBank,
  CreditCard,
  HeartPulse,
  FileText,
  ArrowRight,
  RefreshCw,
  UploadCloud,
  MessageSquare,
  Wallet,
  GitCompareArrows,
  CalendarClock,
  Sparkles,
  ServerOff,
  CheckCircle2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchDashboardOverview,
  fetchHealth,
  formatFileSize,
  formatMoney,
  getApiErrorMessage,
  isBackendConnectionError,
} from "../api/client";
import {
  AlertBanner,
  Badge,
  DashboardSkeleton,
  EmptyState,
  StatCard,
} from "../components/UI";

const CHART_COLORS = [
  "#0B1F3A",
  "#0D9488",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#6366F1",
  "#EC4899",
  "#64748B",
];

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [backendOffline, setBackendOffline] = useState(false);
  const [dateFilter, setDateFilter] = useState("all"); // all | 7d | 30d
  const [showOnboarding, setShowOnboarding] = useState(true);

  const loadAll = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    setBackendOffline(false);

    try {
      const [overview, healthResp] = await Promise.all([
        fetchDashboardOverview(),
        fetchHealth().catch(() => null),
      ]);
      setData(overview);
      setHealth(healthResp);
    } catch (err) {
      const offline = isBackendConnectionError(err);
      setBackendOffline(offline);
      setError(getApiErrorMessage(err));
      // Clear stale data only when backend is completely unreachable
      if (offline) {
        setData(null);
        setHealth(null);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAll(false);
  }, []);

  const filteredDocuments = useMemo(() => {
    const docs = data?.recent_documents || [];
    if (dateFilter === "all") return docs.slice(0, 6);
    const days = dateFilter === "7d" ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return docs
      .filter((d) => {
        const ts = Date.parse(d.uploaded_at || "");
        return !Number.isNaN(ts) && ts >= cutoff;
      })
      .slice(0, 6);
  }, [data, dateFilter]);

  if (loading) return <DashboardSkeleton />;

  const currency = data?.currency || "INR";
  const summary = data?.budget?.summary || {};
  const healthScore = data?.health_score || {};
  const categoryData = Array.isArray(data?.budget?.category_breakdown)
    ? data.budget.category_breakdown.filter((c) => c && c.amount > 0)
    : [];
  const deadlines = Array.isArray(data?.upcoming_deadlines) ? data.upcoming_deadlines : [];

  const hasCashflowData =
    data !== null &&
    (summary.total_income != null ||
      summary.total_expenses != null ||
      summary.total_obligations != null);

  const incomeVsExpenseData = [
    {
      name: "Monthly Overview",
      Income: summary.total_income || 0,
      Expenses: summary.total_expenses || 0,
      Obligations: summary.total_obligations || 0,
      Savings: Math.max(0, summary.estimated_savings || 0),
    },
  ];

  const dbDisconnected =
    !backendOffline &&
    data !== null &&
    data?.database_status?.status !== "connected";

  const isBrandNewUser =
    !backendOffline &&
    data !== null &&
    (data.document_count || 0) === 0 &&
    !hasCashflowData;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Welcome Banner with Navy -> Teal Subtle Gradient */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-navy-900 via-navy-800 to-teal-700 p-6 sm:p-7 text-white shadow-card">
        <div
          className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-teal-400/15 blur-2xl"
          aria-hidden="true"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-teal-200 ring-1 ring-white/15 mb-3">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              AI-Powered Personal Finance Workspace
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Welcome to FinExplainer AI
            </h1>
            <p className="mt-1.5 text-sm text-slate-200/90 leading-relaxed">
              Upload your financial document. Choose your language. Our AI will explain it and read it aloud for you in Telugu, Hindi, Tamil, Kannada, Malayalam, English, and more.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadAll(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white ring-1 ring-white/20 hover:bg-white/20 transition-colors disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="relative mt-5 flex flex-wrap gap-2.5">
          <Link
            to="/documents"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-navy-950 hover:bg-teal-400 transition-colors shadow-sm"
          >
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            Upload Document
          </Link>
          <Link
            to="/chat"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/20 hover:bg-white/20 transition-colors"
          >
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
            Ask AI Chat
          </Link>
          <Link
            to="/budget"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/20 hover:bg-white/20 transition-colors"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            Budget Planner
          </Link>
          <Link
            to="/compare"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/20 hover:bg-white/20 transition-colors"
          >
            <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
            Compare Offers
          </Link>
        </div>

        {/* Live service indicators (only when backend actually responded) */}
        {health && (
          <div className="relative mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-slate-100">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health.services?.groq_configured ? "bg-teal-300" : "bg-amber-300"
                }`}
              />
              Groq AI: {health.services?.groq_configured ? "Ready" : "Not configured"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-slate-100">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health.services?.mongodb?.status === "connected"
                    ? "bg-teal-300"
                    : "bg-amber-300"
                }`}
              />
              MongoDB:{" "}
              {health.services?.mongodb?.status === "connected"
                ? "Connected"
                : "Unavailable"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-slate-100">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health.services?.tesseract_available
                    ? "bg-teal-300"
                    : "bg-slate-300"
                }`}
              />
              OCR:{" "}
              {health.services?.tesseract_available
                ? "Tesseract Ready"
                : "Tesseract Not Installed"}
            </span>
          </div>
        )}
      </section>

      {/* Accurate Connection Diagnostics */}
      {backendOffline && (
        <AlertBanner
          type="error"
          title="Backend Server Unreachable"
          message={
            error ||
            "Cannot reach the FastAPI backend. MongoDB status cannot be checked until the backend server is running."
          }
          action={
            <button
              type="button"
              onClick={() => loadAll(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry Connection
            </button>
          }
        />
      )}

      {!backendOffline && error && (
        <AlertBanner
          type="error"
          title="Error Loading Dashboard"
          message={error}
          onDismiss={() => setError("")}
        />
      )}

      {/* Only show MongoDB banner when backend IS reachable and actually reports DB offline */}
      {dbDisconnected && (
        <AlertBanner
          type="warning"
          title="MongoDB Unavailable"
          message={`${data?.database_status?.message || "Database could not be reached."} Local document upload, extraction, and comparison still work; budget entries and summary history require MongoDB.`}
        />
      )}

      {/* First-Time Onboarding Guide */}
      {isBrandNewUser && showOnboarding && (
        <section className="rounded-2xl border border-teal-200 bg-teal-50/70 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-navy-900">Quick Start Guide</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Follow these 3 simple steps to get personalized insights from your real documents.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowOnboarding(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Hide
            </button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
            {[
              ["1. Upload a Document", "Add a loan PDF, bank statement, DOCX, or image.", "/documents"],
              ["2. Summarize & Translate", "Get plain-language insights in English, Telugu, Hindi, and more.", "/documents"],
              ["3. Build Your Budget", "Extract recurring expenses and unlock your Health Score.", "/budget"],
            ].map(([title, desc, to]) => (
              <Link
                key={title}
                to={to}
                className="rounded-xl bg-white p-3.5 ring-1 ring-teal-200/80 hover:ring-teal-500 transition-all"
              >
                <p className="font-semibold text-navy-900 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                  {title}
                </p>
                <p className="mt-1 text-slate-600">{desc}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* KPI Cards */}
      <section aria-label="Key financial metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          title="Total Income"
          value={data ? formatMoney(summary.total_income, currency) : "—"}
          subtitle={
            !data
              ? "Connect backend"
              : !summary.income_basis || summary.income_basis === "none"
              ? "Add income in Budget"
              : `Source: ${summary.income_basis}`
          }
          icon={TrendingUp}
          accent="emerald"
          tooltip="Total recurring monthly income recorded from documents or manual entry."
        />
        <StatCard
          title="Total Expenses"
          value={data ? formatMoney(summary.total_expenses, currency) : "—"}
          subtitle="Recurring monthly only"
          icon={TrendingDown}
          accent="rose"
          tooltip="Excludes one-time charges, loan principal balances, and unconfirmed ambiguous items."
        />
        <StatCard
          title="Estimated Savings"
          value={data ? formatMoney(summary.estimated_savings, currency) : "—"}
          subtitle={
            summary.savings_rate_percent !== null && summary.savings_rate_percent !== undefined
              ? `${summary.savings_rate_percent}% savings rate`
              : "Requires income & outflow"
          }
          icon={PiggyBank}
          accent="teal"
          tooltip="Calculated as recurring monthly income minus recurring expenses and obligations."
        />
        <StatCard
          title="Obligations"
          value={data ? formatMoney(summary.total_obligations, currency) : "—"}
          subtitle="EMIs & recurring debt"
          icon={CreditCard}
          accent="amber"
          tooltip="Recurring monthly loan EMIs, debt payments, and scheduled insurance premiums."
        />
        <StatCard
          title="Health Score"
          value={
            healthScore.score !== null && healthScore.score !== undefined
              ? `${healthScore.score}/100`
              : "—"
          }
          subtitle={data ? healthScore.rating || "Insufficient Data" : "Connect backend"}
          icon={HeartPulse}
          accent="navy"
          tooltip="Educational overview score (NOT a credit score). Missing fields are never penalized."
        />
      </section>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card"
          aria-label="Monthly Income vs Expenses Chart"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-navy-900">Monthly Income vs Expenses</h2>
              <p className="text-xs text-slate-500">Recurring monthly cash flow comparison</p>
            </div>
            <Badge variant="navy">{currency}</Badge>
          </div>
          {hasCashflowData ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={incomeVsExpenseData} barGap={6}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#475569" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => formatMoney(val, currency)}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #e2e8f0",
                      boxShadow: "0 8px 24px rgba(11,31,58,0.1)",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="Income" fill="#10b981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Expenses" fill="#e11d48" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Obligations" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Savings" fill="#0d9488" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={backendOffline ? ServerOff : Wallet}
              title={backendOffline ? "Backend offline" : "No monthly cash flow yet"}
              description={
                backendOffline
                  ? "Start the FastAPI backend to view your live financial overview."
                  : "Record recurring income or expenses in the Budget Planner to populate this chart."
              }
              action={
                !backendOffline && (
                  <Link
                    to="/budget"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
                  >
                    Open Budget Planner <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )
              }
            />
          )}
        </section>

        <section
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card"
          aria-label="Expense Category Breakdown"
        >
          <div className="mb-4">
            <h2 className="text-base font-bold text-navy-900">Expense Category Breakdown</h2>
            <p className="text-xs text-slate-500">Share of recurring monthly outflow by category</p>
          </div>
          {categoryData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryData}
                    dataKey="amount"
                    nameKey="category"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={84}
                    paddingAngle={2}
                    label={({ category, share_percent }) => `${category} ${share_percent}%`}
                  >
                    {categoryData.map((entry, idx) => (
                      <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatMoney(val, currency)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={PiggyBank}
              title="No categorized spending yet"
              description="Extract recurring expenses from a statement or add entries manually to see category proportions."
              action={
                !backendOffline && (
                  <Link
                    to="/budget"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    Add Expenses <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )
              }
            />
          )}
        </section>
      </div>

      {/* Upcoming Deadlines + Budget Suggestions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <div className="flex items-center gap-2 mb-3">
            <CalendarClock className="h-4 w-4 text-teal-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-navy-900">Detected Payment Deadlines</h2>
          </div>
          {deadlines.length > 0 ? (
            <ul className="space-y-2.5">
              {deadlines.map((dl, idx) => (
                <li
                  key={`${dl.saved_filename}-${idx}`}
                  className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm border border-slate-100"
                >
                  <p className="font-medium text-navy-900">{dl.description}</p>
                  <Link
                    to={`/documents/${encodeURIComponent(dl.saved_filename)}`}
                    className="text-xs text-teal-700 hover:underline mt-0.5 inline-block"
                  >
                    Source: {dl.document_name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CalendarClock}
              title="No deadlines extracted yet"
              description="Summarize a loan agreement or statement with explicit payment due dates to surface reminders here."
            />
          )}
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <h2 className="text-base font-bold text-navy-900 mb-3">Budget Planning Suggestions</h2>
          {data?.budget?.suggestions?.length ? (
            <>
              <ul className="space-y-2.5 text-sm text-slate-700">
                {data.budget.suggestions.map((s, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed">
                    <span className="mt-1 h-1.5 w-1.5 rounded-full bg-teal-600 shrink-0" aria-hidden="true" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-slate-500">{data.budget.disclaimer}</p>
            </>
          ) : (
            <p className="text-sm text-slate-500">
              Suggestions appear once the backend is connected and analyzes your recorded entries.
            </p>
          )}
        </section>
      </div>

      {/* Recent Documents (with Real Upload Date Filter) & Recent AI Explanations */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-navy-900">
              Recent Documents {data ? `(${data.document_count || 0})` : ""}
            </h2>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px]">
              {[
                ["all", "All"],
                ["7d", "7d"],
                ["30d", "30d"],
              ].map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDateFilter(val)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    dateFilter === val
                      ? "bg-white text-navy-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {filteredDocuments.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {filteredDocuments.map((doc) => (
                <Link
                  key={doc.saved_filename}
                  to={`/documents/${encodeURIComponent(doc.saved_filename)}`}
                  className="flex items-center justify-between gap-3 py-3 hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700 text-[10px] font-bold">
                      {doc.file_type}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 truncate">
                        {doc.original_filename}
                      </p>
                      <p className="text-xs text-slate-500">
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
                        : doc.processing_status === "ocr_not_supported"
                        ? "amber"
                        : "slate"
                    }
                  >
                    {doc.processing_status}
                  </Badge>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={FileText}
              title="No documents in this period"
              description="Upload a PDF, DOCX, or image file to begin analyzing it with AI."
              action={
                <Link
                  to="/documents"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
                >
                  Go to Documents <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              }
            />
          )}
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <h2 className="text-base font-bold text-navy-900 mb-4">Recent AI Explanations</h2>
          {(data?.recent_summaries || []).length > 0 ? (
            <div className="space-y-3">
              {data.recent_summaries.slice(0, 4).map((rec) => (
                <Link
                  key={rec.summary_id}
                  to={`/documents/${encodeURIComponent(rec.saved_filename)}`}
                  className="block rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 hover:border-teal-300 hover:bg-teal-50/30 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span className="font-semibold text-navy-900 truncate">
                      {rec.saved_filename}
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {rec.created_at ? new Date(rec.created_at).toLocaleDateString() : ""}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {rec.summary?.simple_summary}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Sparkles}
              title="No AI summaries yet"
              description="Open an uploaded document and generate a plain-language summary to see recent explanations here."
            />
          )}
        </section>
      </div>
    </div>
  );
}
