import React, { useEffect, useState } from "react";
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
  formatMoney,
  getApiErrorMessage,
} from "../api/client";
import { AlertBanner, Badge, LoadingSpinner, StatCard } from "../components/UI";

const CHART_COLORS = [
  "#1c407a",
  "#2e5da8",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
];

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAll = async () => {
    setLoading(true);
    setError("");
    try {
      const [overview, healthResp] = await Promise.all([
        fetchDashboardOverview(),
        fetchHealth().catch(() => null),
      ]);
      setData(overview);
      setHealth(healthResp);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  if (loading) return <LoadingSpinner label="Loading financial dashboard..." />;

  const currency = data?.currency || "INR";
  const summary = data?.budget?.summary || {};
  const healthScore = data?.health_score || {};
  const categoryData = (data?.budget?.category_breakdown || []).filter((c) => c.amount > 0);
  const incomeVsExpenseData = [
    {
      name: "Monthly Overview",
      Income: summary.total_income || 0,
      Expenses: summary.total_expenses || 0,
      Obligations: summary.total_obligations || 0,
      Savings: Math.max(0, summary.estimated_savings || 0),
    },
  ];
  const hasCashflowData =
    summary.total_income !== null ||
    summary.total_expenses !== null ||
    summary.total_obligations !== null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Financial Dashboard</h1>
          <p className="text-sm text-slate-600">
            Real overview grounded strictly in your uploaded documents and recorded budget entries.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {health && (
            <div className="flex items-center gap-1.5 text-xs">
              <Badge variant={health.services?.groq_configured ? "green" : "amber"}>
                Groq: {health.services?.groq_configured ? "Ready" : "Not configured"}
              </Badge>
              <Badge variant={health.services?.mongodb?.status === "connected" ? "green" : "amber"}>
                MongoDB: {health.services?.mongodb?.status === "connected" ? "Connected" : "Offline"}
              </Badge>
            </div>
          )}
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}

      {data?.database_status?.status !== "connected" && (
        <AlertBanner
          type="warning"
          title="MongoDB Unavailable"
          message={`${data?.database_status?.message || "Database is offline."} Local document features still work; budget entries and summary history require MongoDB.`}
        />
      )}

      {/* Sections 1-5: Key Metrics */}
      <section aria-label="Key financial metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          title="Total Income"
          value={formatMoney(summary.total_income, currency)}
          subtitle={summary.income_basis === "none" ? "Add income in Budget" : `Source: ${summary.income_basis}`}
          icon={TrendingUp}
          accent="emerald"
        />
        <StatCard
          title="Total Expenses"
          value={formatMoney(summary.total_expenses, currency)}
          subtitle="Recurring monthly only"
          icon={TrendingDown}
          accent="rose"
        />
        <StatCard
          title="Estimated Savings"
          value={formatMoney(summary.estimated_savings, currency)}
          subtitle={
            summary.savings_rate_percent !== null && summary.savings_rate_percent !== undefined
              ? `${summary.savings_rate_percent}% savings rate`
              : "Needs income & expenses"
          }
          icon={PiggyBank}
          accent="brand"
        />
        <StatCard
          title="Financial Obligations"
          value={formatMoney(summary.total_obligations, currency)}
          subtitle="Recurring EMIs & premiums"
          icon={CreditCard}
          accent="amber"
        />
        <StatCard
          title="Health Score"
          value={healthScore.score !== null && healthScore.score !== undefined ? `${healthScore.score}/100` : "—"}
          subtitle={healthScore.rating || "Insufficient Data"}
          icon={HeartPulse}
          accent="indigo"
        />
      </section>

      {/* Sections 7 & 8: Interactive Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Monthly Income vs Expenses Chart">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Monthly Income vs Expenses</h2>
          {hasCashflowData ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={incomeVsExpenseData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(val) => formatMoney(val, currency)} />
                  <Legend />
                  <Bar dataKey="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Expenses" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Obligations" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Savings" fill="#1c407a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex flex-col items-center justify-center text-center px-4 text-sm text-slate-500">
              <p>No recurring monthly income or expense entries recorded yet.</p>
              <Link to="/budget" className="mt-3 text-brand-600 font-semibold hover:underline">
                Go to Budget Planner →
              </Link>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Expense Category Breakdown">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Expense Category Breakdown</h2>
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
                    outerRadius={82}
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
            <div className="h-56 flex flex-col items-center justify-center text-center px-4 text-sm text-slate-500">
              <p>Categorized monthly expenses will appear here once added or extracted.</p>
              <Link to="/budget" className="mt-3 text-brand-600 font-semibold hover:underline">
                Extract from a document →
              </Link>
            </div>
          )}
        </section>
      </div>

      {/* Sections 6 & 9: Budget Overview & Suggestions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Monthly Budget Overview">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-900">Monthly Budget Overview</h2>
            <Link to="/budget" className="text-xs font-semibold text-brand-600 hover:underline inline-flex items-center gap-1">
              Manage <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Planned Budget</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">{formatMoney(summary.total_planned_budget, currency)}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Recurring Outflow</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">{formatMoney(summary.total_monthly_outflow, currency)}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">One-Time Expenses (excl.)</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">{formatMoney(summary.one_time_expenses, currency)}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Pending Confirmation</dt>
              <dd className="font-semibold text-amber-700 mt-0.5">{summary.ambiguous_count || 0} item(s)</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Budget Planning Suggestions">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Budget Planning Suggestions</h2>
          <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
            {(data?.budget?.suggestions || []).map((s, idx) => (
              <li key={idx}>{s}</li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-slate-500">{data?.budget?.disclaimer}</p>
        </section>
      </div>

      {/* Section 10: Recent Document Analysis */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Recent Document Analysis">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Documents ({data?.document_count || 0})
          </h2>
          <Link to="/documents" className="text-xs font-semibold text-brand-600 hover:underline inline-flex items-center gap-1">
            View all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {(data?.recent_documents || []).length > 0 ? (
          <div className="divide-y divide-slate-100">
            {data.recent_documents.map((doc) => (
              <div key={doc.saved_filename} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="h-4 w-4 text-brand-600 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <Link
                      to={`/documents/${encodeURIComponent(doc.saved_filename)}`}
                      className="text-sm font-medium text-brand-700 hover:underline truncate block"
                    >
                      {doc.original_filename}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {doc.file_type} · {(doc.file_size_bytes / 1024).toFixed(1)} KB
                    </p>
                  </div>
                </div>
                <Badge variant={doc.processing_status === "summarized" ? "green" : "slate"}>
                  {doc.processing_status}
                </Badge>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No documents uploaded yet.</p>
        )}

        {(data?.recent_summaries || []).length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              Recent AI Summary Activity
            </h3>
            <div className="space-y-2">
              {data.recent_summaries.slice(0, 3).map((rec) => (
                <div key={rec.summary_id} className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  <div className="flex justify-between gap-2 font-semibold text-slate-900 mb-1">
                    <span className="truncate">{rec.saved_filename}</span>
                    <span className="text-slate-500 shrink-0">{new Date(rec.created_at).toLocaleString()}</span>
                  </div>
                  <p className="line-clamp-2">{rec.summary?.simple_summary}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
