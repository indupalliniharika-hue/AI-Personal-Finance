import React, { useEffect, useState } from "react";
import {
  Plus,
  Trash2,
  Check,
  FileSearch,
  Pencil,
  Home,
  Utensils,
  Car,
  GraduationCap,
  HeartPulse,
  Zap,
  ShoppingBag,
  MoreHorizontal,
  TrendingUp,
} from "lucide-react";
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
import { useToast } from "../context/ToastContext";
import { AlertBanner, Badge, ConfirmDialog, EmptyState, LoadingSpinner } from "../components/UI";

const CATEGORY_ICONS = {
  Housing: Home,
  Food: Utensils,
  Transportation: Car,
  Education: GraduationCap,
  Healthcare: HeartPulse,
  Utilities: Zap,
  Shopping: ShoppingBag,
  Other: MoreHorizontal,
  Income: TrendingUp,
};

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
  const { notify } = useToast();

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
  const [editingEntry, setEditingEntry] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [targets, setTargets] = useState({});
  const [savingsTargetPct, setSavingsTargetPct] = useState(20);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const loadAll = async () => {
    setLoading(true);
    setError("");
    try {
      const [ov, catResp, docResp] = await Promise.all([
        fetchBudgetOverview(),
        fetchBudgetCategories().catch(() => null),
        fetchDocuments().catch(() => ({ documents: [] })),
      ]);
      setOverview(ov);
      if (catResp?.categories) setCategories(catResp.categories);
      setDocs(docResp.documents || []);
      if (!selectedDoc && docResp.documents?.length) {
        setSelectedDoc(docResp.documents[0].saved_filename);
      }
      setTargets(ov.plan?.category_targets || {});
      setSavingsTargetPct(ov.plan?.savings_target_percent ?? 20);
    } catch (err) {
      setError(getApiErrorMessage(err));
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
    setError("");
    try {
      const res = await extractBudgetFromDoc(selectedDoc, useAi);
      const items = res.items || [];
      setExtractedCandidates(items);
      notify({
        type: "info",
        title: "Extraction Complete",
        message: `Found ${items.length} candidate item(s). Confirm recurring vs one-time before saving.`,
      });
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Extraction Failed", message: msg });
    } finally {
      setBusy("");
    }
  };

  const handleSaveCandidate = async (item, freqOverride) => {
    try {
      await createBudgetEntry({ ...item, frequency: freqOverride || item.frequency });
      setExtractedCandidates((prev) => prev.filter((x) => x !== item));
      notify({ type: "success", title: "Saved", message: `Added "${item.label}" to budget.` });
      await loadAll();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Save Failed", message: msg });
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!form.label.trim() || form.amount === "") return;
    setError("");
    try {
      await createBudgetEntry({
        ...form,
        amount: Number(form.amount),
        category: form.entry_type === "income" ? "Income" : form.category,
      });
      setForm(EMPTY_FORM);
      notify({ type: "success", title: "Entry Added", message: `Saved "${form.label}".` });
      await loadAll();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Save Failed", message: msg });
    }
  };

  const handleUpdateSubmit = async (e) => {
    e.preventDefault();
    if (!editingEntry) return;
    try {
      await updateBudgetEntry(editingEntry.entry_id, {
        label: editingEntry.label,
        category: editingEntry.category,
        amount: Number(editingEntry.amount),
        frequency: editingEntry.frequency,
        notes: editingEntry.notes || "",
      });
      notify({ type: "success", title: "Entry Updated", message: `Updated "${editingEntry.label}".` });
      setEditingEntry(null);
      await loadAll();
    } catch (err) {
      const msg = getApiErrorMessage(err);
      setError(msg);
      notify({ type: "error", title: "Update Failed", message: msg });
    }
  };

  const handleConfirmFrequency = async (entryId, frequency) => {
    try {
      await updateBudgetEntry(entryId, { frequency });
      notify({ type: "success", title: "Confirmed", message: `Marked item as ${frequency}.` });
      await loadAll();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const { entry_id, label } = deleteTarget;
    setDeleteTarget(null);
    try {
      await deleteBudgetEntry(entry_id);
      notify({ type: "success", title: "Entry Deleted", message: `Removed "${label}".` });
      await loadAll();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    setError("");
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
      notify({ type: "success", title: "Targets Saved", message: "Monthly budget targets updated." });
      await loadAll();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  if (loading) return <LoadingSpinner label="Loading budget planning assistant..." />;

  const currency = overview?.currency || "INR";
  const summary = overview?.summary || {};
  const plannedVsActual = overview?.planned_vs_actual || [];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Budget Planner</h1>
        <p className="text-sm text-slate-600">
          Distinguishes extracted, user-entered, and estimated values. One-time payments and loan principals are never counted as recurring monthly expenses.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}
      {!error && overview && overview?.database_status?.status !== "connected" && (
        <AlertBanner
          type="warning"
          title="MongoDB Unavailable"
          message={`${overview?.database_status?.message || "Database offline."} Connect MongoDB to save budget entries and monthly targets.`}
        />
      )}
      {busy && <LoadingSpinner label={busy} />}

      {/* KPI Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Recurring Income", formatMoney(summary.total_income, currency), "text-emerald-700"],
          ["Recurring Expenses", formatMoney(summary.total_expenses, currency), "text-rose-700"],
          ["Obligations (EMI)", formatMoney(summary.total_obligations, currency), "text-amber-700"],
          ["Estimated Savings", formatMoney(summary.estimated_savings, currency), "text-teal-700"],
          ["One-Time (Excl.)", formatMoney(summary.one_time_expenses, currency), "text-slate-600"],
        ].map(([label, val, color]) => (
          <div key={label} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
            <p className={`tabular-nums text-xl font-bold mt-1.5 ${color}`}>{val}</p>
          </div>
        ))}
      </div>

      {/* Extract from Uploaded Document */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <FileSearch className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="mr-auto">
            <h2 className="text-sm font-bold text-navy-900">Extract Items from Uploaded Document</h2>
            <p className="text-xs text-slate-500">Review extracted frequency before adding to monthly totals.</p>
          </div>
          <select
            aria-label="Select document to extract budget items"
            value={selectedDoc}
            onChange={(e) => setSelectedDoc(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-navy-900 max-w-[240px]"
          >
            {docs.length === 0 && <option value="">No documents uploaded</option>}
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
            className="rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
          >
            Extract (AI)
          </button>
          <button
            type="button"
            disabled={!selectedDoc || Boolean(busy)}
            onClick={() => handleExtractCandidates(false)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Extract (Rules)
          </button>
        </div>

        {extractedCandidates.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            {extractedCandidates.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-navy-900">{item.label}</span>
                  <span className="tabular-nums font-semibold text-slate-700">
                    — {formatMoney(item.amount, item.currency)}
                  </span>
                  <Badge variant="navy">{item.entry_type}</Badge>
                  <Badge variant="slate">{item.category}</Badge>
                  <Badge
                    variant={
                      item.frequency === "ambiguous"
                        ? "amber"
                        : item.frequency === "one_time"
                        ? "purple"
                        : "teal"
                    }
                  >
                    {item.frequency}
                  </Badge>
                  {item.source_page && <span className="text-slate-400">({item.source_page})</span>}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSaveCandidate(item, "recurring")}
                    className="rounded-lg bg-teal-600 px-2.5 py-1 text-white font-semibold hover:bg-teal-700"
                  >
                    Save Recurring
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveCandidate(item, "one_time")}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                  >
                    Save One-Time
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Manual Entry + Monthly Targets */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleManualSubmit}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card space-y-4"
        >
          <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
            <Plus className="h-4 w-4 text-teal-600" aria-hidden="true" /> Add Budget Entry
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              aria-label="Entry type"
              value={form.entry_type}
              onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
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
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm disabled:opacity-60"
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
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:bg-white focus:border-teal-500"
              required
            />
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Amount"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm tabular-nums focus:bg-white focus:border-teal-500"
              required
            />
            <select
              aria-label="Frequency"
              value={form.frequency}
              onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
            >
              <option value="recurring">Recurring Monthly</option>
              <option value="one_time">One-Time</option>
              <option value="ambiguous">Needs Confirmation</option>
            </select>
            <select
              aria-label="Data source"
              value={form.source}
              onChange={(e) => setForm({ ...form, source: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
            >
              <option value="user_entered">User Entered</option>
              <option value="estimated">Estimated</option>
            </select>
          </div>
          <button
            type="submit"
            className="rounded-xl bg-navy-900 px-5 py-2 text-sm font-semibold text-white hover:bg-navy-800 transition-colors"
          >
            Save Entry
          </button>
        </form>

        <form
          onSubmit={handleSavePlan}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card space-y-4"
        >
          <h2 className="text-base font-bold text-navy-900">Planned Monthly Targets</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {categories.map((cat) => {
              const Icon = CATEGORY_ICONS[cat] || MoreHorizontal;
              return (
                <label
                  key={cat}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Icon className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                    {cat}
                  </span>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={targets[cat] ?? ""}
                    onChange={(e) => setTargets({ ...targets, [cat]: e.target.value })}
                    className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs tabular-nums"
                  />
                </label>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <label htmlFor="savings-pct" className="text-xs font-medium text-slate-700">
              Suggested Savings Target (%)
            </label>
            <input
              id="savings-pct"
              type="number"
              min="0"
              max="90"
              value={savingsTargetPct}
              onChange={(e) => setSavingsTargetPct(e.target.value)}
              className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs tabular-nums"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700 transition-colors"
          >
            Save Monthly Plan
          </button>
        </form>
      </div>

      {/* 50/30/20 Educational Guidance */}
      {overview?.suggested_budget && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card space-y-4">
          <div>
            <h2 className="text-base font-bold text-navy-900">
              50 / 30 / 20 Educational Budgeting Guide
            </h2>
            <p className="text-xs text-slate-500">{overview.suggested_budget.basis}</p>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full flex bg-slate-100">
            <div className="bg-navy-900 h-full" style={{ width: `${overview.suggested_budget.needs_percent}%` }} />
            <div className="bg-sky-500 h-full" style={{ width: `${overview.suggested_budget.wants_percent}%` }} />
            <div className="bg-teal-500 h-full" style={{ width: `${overview.suggested_budget.savings_percent}%` }} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <div className="rounded-xl bg-navy-50 p-3.5">
              <p className="text-xs font-medium text-navy-700">Needs ({overview.suggested_budget.needs_percent}%)</p>
              <p className="tabular-nums text-lg font-bold text-navy-900 mt-0.5">
                {formatMoney(overview.suggested_budget.needs_allocation, currency)}
              </p>
            </div>
            <div className="rounded-xl bg-sky-50 p-3.5">
              <p className="text-xs font-medium text-sky-700">Wants ({overview.suggested_budget.wants_percent}%)</p>
              <p className="tabular-nums text-lg font-bold text-sky-900 mt-0.5">
                {formatMoney(overview.suggested_budget.wants_allocation, currency)}
              </p>
            </div>
            <div className="rounded-xl bg-teal-50 p-3.5">
              <p className="text-xs font-medium text-teal-700">Savings ({overview.suggested_budget.savings_percent}%)</p>
              <p className="tabular-nums text-lg font-bold text-teal-900 mt-0.5">
                {formatMoney(overview.suggested_budget.savings_allocation, currency)}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Planned vs Actual Chart */}
      {plannedVsActual.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
          <h2 className="text-base font-bold text-navy-900 mb-3">Planned vs Actual Expenses</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={plannedVsActual}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="category" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(val) => formatMoney(val, currency)} />
                <Legend />
                <Bar dataKey="planned" name="Planned" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                <Bar dataKey="actual" name="Actual" fill="#0D9488" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Recorded Entries Table */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-navy-900">
            Recorded Entries ({overview?.entries?.length || 0})
          </h2>
        </div>
        {(overview?.entries || []).length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Plus}
              title="No budget entries yet"
              description="Add your monthly income and expenses manually or extract them from an uploaded document above."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Item</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3">Frequency</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.entries.map((entry) => {
                  const Icon = CATEGORY_ICONS[entry.category] || MoreHorizontal;
                  return (
                    <tr key={entry.entry_id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-navy-900">{entry.label}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                          {entry.entry_type} · {entry.category}
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums font-bold text-navy-900">
                        {formatMoney(entry.amount, entry.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            entry.source === "extracted"
                              ? "blue"
                              : entry.source === "estimated"
                              ? "amber"
                              : "slate"
                          }
                        >
                          {entry.source}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            entry.frequency === "ambiguous"
                              ? "amber"
                              : entry.frequency === "one_time"
                              ? "purple"
                              : "teal"
                          }
                        >
                          {entry.frequency}
                        </Badge>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap space-x-1">
                        {entry.frequency === "ambiguous" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleConfirmFrequency(entry.entry_id, "recurring")}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2 py-1 text-xs font-semibold text-white"
                            >
                              <Check className="h-3 w-3" /> Recurring
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmFrequency(entry.entry_id, "one_time")}
                              className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-700"
                            >
                              One-Time
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingEntry({ ...entry })}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                          aria-label={`Edit ${entry.label}`}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(entry)}
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          aria-label={`Delete ${entry.label}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs text-slate-500">{overview?.disclaimer}</p>

      {/* Edit Modal */}
      {editingEntry && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit budget entry"
        >
          <div className="fixed inset-0 bg-navy-950/50 backdrop-blur-[2px]" onClick={() => setEditingEntry(null)} />
          <form
            onSubmit={handleUpdateSubmit}
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-base font-bold text-navy-900">Edit Budget Entry</h3>
            <div className="space-y-3">
              <input
                type="text"
                value={editingEntry.label}
                onChange={(e) => setEditingEntry({ ...editingEntry, label: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              />
              <input
                type="number"
                min="0"
                step="0.01"
                value={editingEntry.amount}
                onChange={(e) => setEditingEntry({ ...editingEntry, amount: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                required
              />
              {editingEntry.entry_type !== "income" && (
                <select
                  value={editingEntry.category}
                  onChange={(e) => setEditingEntry({ ...editingEntry, category: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
              <select
                value={editingEntry.frequency}
                onChange={(e) => setEditingEntry({ ...editingEntry, frequency: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="recurring">Recurring Monthly</option>
                <option value="one_time">One-Time</option>
                <option value="ambiguous">Needs Confirmation</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Budget Entry?"
        message={`Remove "${deleteTarget?.label}" (${formatMoney(deleteTarget?.amount, deleteTarget?.currency)}) from your budget?`}
        confirmLabel="Delete"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
