import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { HeartPulse, CheckCircle2, AlertTriangle, Info, ArrowRight } from "lucide-react";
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

function CircularScoreRing({ score }) {
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const hasScore = score !== null && score !== undefined;
  const pct = hasScore ? Math.max(0, Math.min(100, Number(score))) : 0;
  const offset = circumference - (pct / 100) * circumference;
  const strokeColor = !hasScore
    ? "#cbd5e1"
    : pct >= 80
    ? "#0D9488"
    : pct >= 60
    ? "#0EA5E9"
    : pct >= 40
    ? "#F59E0B"
    : "#E11D48";

  return (
    <div className="relative h-40 w-40 shrink-0 flex items-center justify-center">
      <svg className="h-40 w-40 -rotate-90" viewBox="0 0 160 160" aria-hidden="true">
        <circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="14"
        />
        <circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.7s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="tabular-nums text-4xl font-extrabold text-navy-900">
          {hasScore ? pct : "—"}
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {hasScore ? "out of 100" : "no score"}
        </span>
      </div>
    </div>
  );
}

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
  if (error) return <AlertBanner type="error" title="Could Not Load Health Score" message={error} />;

  const currency = data?.currency || "INR";
  const metrics = data?.metrics || {};
  const breakdown = Array.isArray(data?.breakdown) ? data.breakdown : [];
  const chartData = breakdown
    .filter((c) => c && c.available && c.raw_score != null)
    .map((c) => ({ name: c.label, Score: c.raw_score }));

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Financial Health Score</h1>
        <p className="text-sm text-slate-600">{data?.disclaimer}</p>
      </div>

      {data?.database_status && data.database_status.status !== "connected" && (
        <AlertBanner
          type="warning"
          title="MongoDB Unavailable"
          message={`${data.database_status.message || "Database could not be reached."} Scores below reflect only available data.`}
        />
      )}

      {/* Hero Score Card with Circular Progress Visualization */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-card flex flex-wrap items-center justify-between gap-6">
        <div className="flex flex-wrap items-center gap-6">
          <CircularScoreRing score={data?.score} />
          <div className="max-w-lg">
            <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
              Educational Financial Overview
            </p>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 flex items-center gap-2">
              <HeartPulse className="h-6 w-6 text-teal-600" aria-hidden="true" />
              {data?.rating}
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">{data?.message}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Badge variant="navy">Data Coverage: {data?.data_completeness_percent ?? 0}%</Badge>
              <Badge variant="teal">Missing data never penalized</Badge>
            </div>
          </div>
        </div>
        {data?.status === "insufficient_data" && (
          <Link
            to="/budget"
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
          >
            Add Budget Data <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </section>

      {/* Key Metrics */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Monthly Income", formatMoney(metrics.monthly_income, currency), "text-emerald-700"],
          ["Monthly Expenses", formatMoney(metrics.monthly_expenses, currency), "text-rose-700"],
          ["Estimated Savings", formatMoney(metrics.estimated_savings, currency), "text-teal-700"],
          ["Recurring Obligations", formatMoney(metrics.monthly_obligations, currency), "text-amber-700"],
        ].map(([label, val, color]) => (
          <div key={label} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
            <p className={`tabular-nums text-2xl font-bold mt-1.5 ${color}`}>{val}</p>
          </div>
        ))}
      </section>

      {/* Score Breakdown + Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <h2 className="text-base font-bold text-navy-900 mb-1">How Your Score Is Calculated</h2>
          <p className="text-xs text-slate-500 mb-4 leading-relaxed">{data?.methodology}</p>
          <div className="space-y-3">
            {breakdown.map((comp) => (
              <div key={comp.key} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-navy-900">{comp.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500">
                      Base {comp.base_weight}%{comp.available ? ` · Eff. ${comp.effective_weight}%` : " · Excluded"}
                    </span>
                    <Badge variant={comp.available ? "teal" : "slate"}>
                      {comp.available ? `${comp.raw_score}/100` : "Not available"}
                    </Badge>
                  </div>
                </div>
                {comp.available && (
                  <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-navy-800 to-teal-500"
                      style={{ width: `${comp.raw_score}%` }}
                    />
                  </div>
                )}
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{comp.explanation}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <h2 className="text-base font-bold text-navy-900 mb-3">Indicator Comparison</h2>
          {chartData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Score" fill="#0D9488" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-14 text-center text-sm text-slate-500">
              Add monthly income and recurring expenses in the Budget Planner to see your breakdown chart.
            </div>
          )}
        </section>
      </div>

      {/* Indicators & Suggestions */}
      <div className="grid gap-5 md:grid-cols-3">
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 text-sm">
          <h3 className="font-bold text-emerald-900 flex items-center gap-1.5 mb-2.5">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Positive Indicators
          </h3>
          {data?.positive_indicators?.length ? (
            <ul className="list-disc pl-4 space-y-1.5 text-emerald-950 text-xs leading-relaxed">
              {data.positive_indicators.map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-slate-600">None detected yet.</p>
          )}
        </section>

        <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 text-sm">
          <h3 className="font-bold text-amber-900 flex items-center gap-1.5 mb-2.5">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Needs Attention
          </h3>
          {data?.attention_areas?.length ? (
            <ul className="list-disc pl-4 space-y-1.5 text-amber-950 text-xs leading-relaxed">
              {data.attention_areas.map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-slate-600">No urgent attention areas flagged.</p>
          )}
        </section>

        <section className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5 text-sm">
          <h3 className="font-bold text-teal-900 flex items-center gap-1.5 mb-2.5">
            <Info className="h-4 w-4" aria-hidden="true" /> Educational Suggestions
          </h3>
          <ul className="list-disc pl-4 space-y-1.5 text-navy-900 text-xs leading-relaxed">
            {(data?.suggestions || []).map((x, i) => <li key={i}>{x}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
