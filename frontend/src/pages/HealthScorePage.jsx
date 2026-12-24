import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { HeartPulse, CheckCircle2, AlertTriangle, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchHealthScore, formatMoney, getApiErrorMessage } from "../api/client";
import { AlertBanner, Badge, LoadingSpinner } from "../components/UI";

export default function HealthScorePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchHealthScore()
      .then((res) => setData(res))
      .catch((err) => setError(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSpinner label="Calculating Financial Health Score..." />;
  if (error) return <AlertBanner type="error" message={error} />;

  const currency = data?.currency || "INR";
  const metrics = data?.metrics || {};
  const breakdown = data?.breakdown || [];
  const chartData = breakdown
    .filter((c) => c.available)
    .map((c) => ({ name: c.label, Score: c.raw_score }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Financial Health Score</h1>
        <p className="text-sm text-slate-600">{data?.disclaimer}</p>
      </div>

      {/* Hero Score Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-50 border-4 border-brand-600 text-2xl font-extrabold text-brand-700">
            {data?.score !== null && data?.score !== undefined ? data.score : "—"}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Educational Overview Score (out of 100)
            </p>
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <HeartPulse className="h-5 w-5 text-brand-600" aria-hidden="true" />
              {data?.rating}
            </h2>
            <p className="text-sm text-slate-600 mt-1 max-w-xl">{data?.message}</p>
          </div>
        </div>
        <div className="text-right">
          <Badge variant="blue">Data Coverage: {data?.data_completeness_percent ?? 0}%</Badge>
          <p className="text-[11px] text-slate-500 mt-1">Missing data is never penalized.</p>
          {data?.status === "insufficient_data" && (
            <Link to="/budget" className="mt-2 inline-block text-xs font-semibold text-brand-600 hover:underline">
              Add income & expenses →
            </Link>
          )}
        </div>
      </section>

      {/* Metrics Row */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        {[
          ["Monthly Income", formatMoney(metrics.monthly_income, currency)],
          ["Monthly Expenses", formatMoney(metrics.monthly_expenses, currency)],
          ["Estimated Savings", formatMoney(metrics.estimated_savings, currency)],
          ["Monthly Obligations", formatMoney(metrics.monthly_obligations, currency)],
        ].map(([label, val]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-lg font-bold text-slate-900 mt-1">{val}</p>
          </div>
        ))}
      </section>

      {/* Score Breakdown + Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900 mb-3">How Your Score Is Calculated</h2>
          <p className="text-xs text-slate-500 mb-4">{data?.methodology}</p>
          <div className="space-y-3">
            {breakdown.map((comp) => (
              <div key={comp.key} className="rounded-lg border border-slate-100 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{comp.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">
                      Base {comp.base_weight}%{comp.available ? ` · Effective ${comp.effective_weight}%` : " · Excluded"}
                    </span>
                    <Badge variant={comp.available ? "blue" : "slate"}>
                      {comp.available ? `${comp.raw_score}/100` : "Not available"}
                    </Badge>
                  </div>
                </div>
                <p className="text-xs text-slate-600 mt-1">{comp.explanation}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Indicator Scores</h2>
          {chartData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Score" fill="#1c407a" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-12 text-center">
              Chart will appear once enough income and expense entries are recorded.
            </p>
          )}
        </section>
      </div>

      {/* Indicators & Suggestions */}
      <div className="grid gap-6 md:grid-cols-3">
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm">
          <h3 className="font-semibold text-emerald-900 flex items-center gap-1.5 mb-2">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Positive Indicators
          </h3>
          {data?.positive_indicators?.length ? (
            <ul className="list-disc pl-4 space-y-1 text-emerald-900 text-xs">
              {data.positive_indicators.map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-slate-600">None detected yet.</p>
          )}
        </section>

        <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm">
          <h3 className="font-semibold text-amber-900 flex items-center gap-1.5 mb-2">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Needs Attention
          </h3>
          {data?.attention_areas?.length ? (
            <ul className="list-disc pl-4 space-y-1 text-amber-900 text-xs">
              {data.attention_areas.map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-slate-600">No urgent attention areas flagged.</p>
          )}
        </section>

        <section className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-sm">
          <h3 className="font-semibold text-blue-900 flex items-center gap-1.5 mb-2">
            <Info className="h-4 w-4" aria-hidden="true" /> Practical Suggestions
          </h3>
          <ul className="list-disc pl-4 space-y-1 text-blue-900 text-xs">
            {(data?.suggestions || []).map((x, i) => <li key={i}>{x}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
