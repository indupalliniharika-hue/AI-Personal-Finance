import React, { useEffect, useState } from "react";
import { Plus, Trash2, Check, FileSearch } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  createBudgetEntry,
  deleteBudgetEntry,
  extractBudgetFromDoc,
  fetchBudgetCategories,
  fetchBudgetOverview,
  fetchDocuments,
  formatMoney,
  getApiErrorMessage,
  saveBudgetPlan,
  updateBudgetEntry,
} from "../api/client";
import { AlertBanner, Badge, LoadingSpinner } from "../components/UI";

const EMPTY_FORM = {
  entry_type: "expense",
  category: "Food",
  label: "",
  amount: "",
  frequency: "recurring",
  source: "user_entered",
  notes: "",
};

export default function BudgetPage() {
  const [overview, setOverview] = useState(null);
  const [categories, setCategories] = useState([
    "Housing",
    "Food",
    "Transportation",
    "Education",
    "Healthcare",
    "Utilities",
    "Shopping",
    "Other",
  ]);
  const [docs, setDocs] = useState([]);
  const [selectedDoc, setSelectedDoc] = useState("");
  const [extractedCandidates, setExtractedCandidates] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [targets, setTargets] = useState({});
  const [savingsTargetPct, setSavingsTargetPct] = useState(20);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, catResp, docResp] = await Promise.all([
        fetchBudgetOverview(),
        fetchBudgetCategories().catch(() => null),
        fetchDocuments().catch(() => ({ documents: [] })),
      ]);
      setOverview(ov);
      if (catResp?.categories) setCategories(catResp.categories);
      setDocs(docResp.documents || []);
      if (!selectedDoc && docResp.documents?.length) setSelectedDoc(docResp.documents[0].saved_filename);
      setTargets(ov.plan?.category_targets || {});
      setSavingsTargetPct(ov.plan?.savings_target_percent ?? 20);
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleExtractCandidates = async (useAi) => {
    if (!selectedDoc) return;
    setBusy(useAi ? "Extracting budget items with AI..." : "Extracting budget items (rules)...");
    setMessage(null);
    try {
      const res = await extractBudgetFromDoc(selectedDoc, useAi);
      setExtractedCandidates(res.items || []);
      setMessage({
        type: "info",
        text: `Found ${(res.items || []).length} candidate item(s). Review frequency (recurring vs one-time) before saving.`,
      });
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    } finally {
      setBusy("");
    }
  };

  const handleSaveCandidate = async (item, freqOverride) => {
    try {
      await createBudgetEntry({ ...item, frequency: freqOverride || item.frequency });
      setExtractedCandidates((prev) => prev.filter((x) => x !== item));
      await loadAll();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!form.label.trim() || form.amount === "") return;
    setMessage(null);
    try {
      await createBudgetEntry({
        ...form,
        amount: Number(form.amount),
        category: form.entry_type === "income" ? "Income" : form.category,
      });
      setForm(EMPTY_FORM);
      setMessage({ type: "success", text: "Budget entry saved." });
      await loadAll();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    }
  };

  const handleConfirmFrequency = async (entryId, frequency) => {
    try {
      await updateBudgetEntry(entryId, { frequency });
      await loadAll();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    }
  };

  const handleDeleteEntry = async (entryId) => {
    try {
      await deleteBudgetEntry(entryId);
      await loadAll();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    }
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      const numericTargets = {};
      Object.entries(targets).forEach(([k, v]) => {
        if (v !== "" && v !== null && !Number.isNaN(Number(v))) {
          numericTargets[k] = Number(v);
        }
      });
      await saveBudgetPlan({
        currency: overview?.currency || "INR",
        savings_target_percent: Number(savingsTargetPct),
        category_targets: numericTargets,
      });
      setMessage({ type: "success", text: "Planned monthly budget targets saved." });
      await loadAll();
    } catch (err) {
      setMessage({ type: "error", text: getApiErrorMessage(err) });
    }
  };

  if (loading) return <LoadingSpinner label="Loading budget planning assistant..." />;

  const currency = overview?.currency || "INR";
  const summary = overview?.summary || {};
  const plannedVsActual = overview?.planned_vs_actual || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">AI Budget Planning Assistant</h1>
        <p className="text-sm text-slate-600">
          Educational budget planning distinguishing extracted, user-entered, and estimated values — one-time payments are excluded from recurring monthly totals.
        </p>
      </div>

      {message && <AlertBanner type={message.type} message={message.text} onDismiss={() => setMessage(null)} />}
      {overview?.database_status?.status !== "connected" && (
        <AlertBanner
          type="warning"
          message={`${overview?.database_status?.message || "MongoDB unavailable."} Connect MongoDB to persist budget entries and targets.`}
        />
      )}
      {busy && <LoadingSpinner label={busy} />}

      {/* Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-sm">
        {[
          ["Recurring Income", formatMoney(summary.total_income, currency)],
          ["Recurring Expenses", formatMoney(summary.total_expenses, currency)],
          ["Recurring Obligations", formatMoney(summary.total_obligations, currency)],
          ["Estimated Savings", formatMoney(summary.estimated_savings, currency)],
          ["One-Time (Excluded)", formatMoney(summary.one_time_expenses, currency)],
        ].map(([label, val]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">{val}</p>
          </div>
        ))}
      </div>

      {/* Extract from Uploaded Document */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <FileSearch className="h-5 w-5 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">Extract Items from Document</h2>
          <select
            aria-label="Select document to extract budget items"
            value={selectedDoc}
            onChange={(e) => setSelectedDoc(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
          >
            {docs.map((d) => (
              <option key={d.saved_filename} value={d.saved_filename}>
                {d.original_filename}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!selectedDoc || Boolean(busy)}
            onClick={() => handleExtractCandidates(true)}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            Extract (AI)
          </button>
          <button
            type="button"
            disabled={!selectedDoc || Boolean(busy)}
            onClick={() => handleExtractCandidates(false)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Extract (Rules)
          </button>
        </div>

        {extractedCandidates.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            {extractedCandidates.map((item, idx) => (
              <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{item.label}</span>{" "}
                  <span className="text-slate-600">— {formatMoney(item.amount, item.currency)}</span>{" "}
                  <Badge variant="blue">{item.entry_type}</Badge>{" "}
                  <Badge variant="slate">{item.category}</Badge>{" "}
                  <Badge variant={item.frequency === "ambiguous" ? "amber" : item.frequency === "one_time" ? "purple" : "green"}>
                    {item.frequency}
                  </Badge>
                  {item.source_page && <span className="text-slate-400 ml-1">({item.source_page})</span>}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSaveCandidate(item, "recurring")}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-white font-medium hover:bg-emerald-700"
                  >
                    Save Recurring
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveCandidate(item, "one_time")}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                  >
                    Save One-Time
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Manual Entry + Planned Budget Targets */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={handleManualSubmit} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Plus className="h-4 w-4 text-brand-600" aria-hidden="true" /> Add Manual Entry
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              aria-label="Entry type"
              value={form.entry_type}
              onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="obligation">Obligation (EMI/Debt)</option>
            </select>
            <select
              aria-label="Category"
              value={form.entry_type === "income" ? "Income" : form.category}
              disabled={form.entry_type === "income"}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
            >
              {form.entry_type === "income" ? (
                <option value="Income">Income</option>
              ) : (
                categories.map((c) => <option key={c} value={c}>{c}</option>)
              )}
            </select>
            <input
              type="text"
              placeholder="Label (e.g., Monthly Rent)"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Amount"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
            <select
              aria-label="Frequency"
              value={form.frequency}
              onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="recurring">Recurring Monthly</option>
              <option value="one_time">One-Time</option>
              <option value="ambiguous">Needs Confirmation</option>
            </select>
            <select
              aria-label="Data source"
              value={form.source}
              onChange={(e) => setForm({ ...form, source: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="user_entered">User Entered</option>
              <option value="estimated">Estimated</option>
            </select>
          </div>
          <button
            type="submit"
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Save Entry
          </button>
        </form>

        <form onSubmit={handleSavePlan} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Planned Monthly Budget Targets</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((cat) => (
              <label key={cat} className="flex items-center justify-between gap-2 text-xs text-slate-700">
                <span>{cat}</span>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={targets[cat] ?? ""}
                  onChange={(e) => setTargets({ ...targets, [cat]: e.target.value })}
                  className="w-28 rounded border border-slate-300 px-2 py-1 text-right text-xs"
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <label htmlFor="savings-pct" className="text-xs text-slate-700">
              Suggested Savings Target (%)
            </label>
            <input
              id="savings-pct"
              type="number"
              min="0"
              max="90"
              value={savingsTargetPct}
              onChange={(e) => setSavingsTargetPct(e.target.value)}
              className="w-20 rounded border border-slate-300 px-2 py-1 text-right text-xs"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Save Budget Targets
          </button>
        </form>
      </div>

      {/* Planned vs Actual Chart */}
      {plannedVsActual.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Planned Budget vs Actual Expenses</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={plannedVsActual}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val) => formatMoney(val, currency)} />
                <Legend />
                <Bar dataKey="planned" name="Planned" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="actual" name="Actual" fill="#1c407a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Recorded Entries Table */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Recorded Entries ({overview?.entries?.length || 0})
          </h2>
        </div>
        {(overview?.entries || []).length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">No budget entries recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Label</th>
                  <th className="px-4 py-2.5">Type / Category</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Frequency</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.entries.map((entry) => (
                  <tr key={entry.entry_id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{entry.label}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {entry.entry_type} · {entry.category}
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{formatMoney(entry.amount, entry.currency)}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant={entry.source === "extracted" ? "blue" : entry.source === "estimated" ? "amber" : "slate"}>
                        {entry.source}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={entry.frequency === "ambiguous" ? "amber" : entry.frequency === "one_time" ? "purple" : "green"}>
                        {entry.frequency}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {entry.frequency === "ambiguous" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleConfirmFrequency(entry.entry_id, "recurring")}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-xs text-white mr-1"
                            title="Confirm as recurring monthly"
                          >
                            <Check className="h-3 w-3" /> Recurring
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmFrequency(entry.entry_id, "one_time")}
                            className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 mr-1"
                          >
                            One-Time
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(entry.entry_id)}
                        className="rounded p-1.5 text-red-600 hover:bg-red-50"
                        aria-label={`Delete ${entry.label}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Suggested Budget + Educational Guidance */}
      {overview?.suggested_budget && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Suggested Monthly Budget (Educational Guideline)</h2>
          <p className="text-xs text-slate-500">{overview.suggested_budget.basis}</p>
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Needs ({overview.suggested_budget.needs_percent}%)</p>
              <p className="font-bold text-slate-900">{formatMoney(overview.suggested_budget.needs_allocation, currency)}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Wants ({overview.suggested_budget.wants_percent}%)</p>
              <p className="font-bold text-slate-900">{formatMoney(overview.suggested_budget.wants_allocation, currency)}</p>
            </div>
            <div className="rounded-lg bg-emerald-50 p-3">
              <p className="text-xs text-emerald-700">Savings ({overview.suggested_budget.savings_percent}%)</p>
              <p className="font-bold text-emerald-900">{formatMoney(overview.suggested_budget.savings_allocation, currency)}</p>
            </div>
          </div>
        </section>
      )}

      <p className="text-xs text-slate-500">{overview?.disclaimer}</p>
    </div>
  );
}
