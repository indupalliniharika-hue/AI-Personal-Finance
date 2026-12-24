import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, HelpCircle, Info, Loader2, X } from "lucide-react";

export function LoadingSpinner({ label = "Loading..." }) {
  return (
    <div
      className="flex items-center justify-center gap-2.5 py-6 text-slate-600"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-5 w-5 animate-spin text-teal-600" aria-hidden="true" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function Skeleton({ className = "" }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-slate-200/70 ${className}`}
      aria-hidden="true"
    />
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <Skeleton className="h-32 w-full rounded-2xl" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[...Array(5)].map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  );
}

export function AlertBanner({ type = "info", title, message, action, onDismiss }) {
  const styles = {
    error: "bg-rose-50 border-rose-200 text-rose-900",
    warning: "bg-amber-50 border-amber-200 text-amber-950",
    success: "bg-teal-50 border-teal-200 text-teal-950",
    info: "bg-navy-50 border-navy-100 text-navy-900",
  };
  const iconColors = {
    error: "text-rose-600",
    warning: "text-amber-600",
    success: "text-teal-600",
    info: "text-navy-600",
  };
  const Icon =
    type === "success"
      ? CheckCircle2
      : type === "error" || type === "warning"
      ? AlertCircle
      : Info;

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      className={`animate-fade-in flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3.5 text-sm ${
        styles[type] || styles.info
      }`}
    >
      <Icon
        className={`h-5 w-5 shrink-0 mt-0.5 ${iconColors[type] || iconColors.info}`}
        aria-hidden="true"
      />
      <div className="flex-1 min-w-[200px]">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <p className="break-words text-[13px] leading-relaxed">{message}</p>
        {action && <div className="mt-2.5">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5"
          aria-label="Dismiss message"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function FinancialTooltip({ text }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        className="ml-1 text-slate-400 hover:text-teal-600 transition-colors"
        aria-label={text}
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 w-56 rounded-lg bg-navy-900 px-3 py-2 text-[11px] font-normal normal-case tracking-normal leading-relaxed text-white shadow-lg"
        >
          {text}
        </span>
      )}
    </span>
  );
}

export function StatCard({ title, value, subtitle, icon: Icon, accent = "navy", tooltip }) {
  const accents = {
    navy: "bg-navy-50 text-navy-700 ring-navy-100",
    teal: "bg-teal-50 text-teal-700 ring-teal-100",
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    amber: "bg-amber-50 text-amber-700 ring-amber-100",
    rose: "bg-rose-50 text-rose-700 ring-rose-100",
  };

  return (
    <div className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition-all duration-200 hover:shadow-card-hover hover:border-slate-300">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span className="truncate">{title}</span>
            {tooltip && <FinancialTooltip text={tooltip} />}
          </p>
          <p className="tabular-nums mt-2 text-2xl font-bold tracking-tight text-navy-900 truncate">
            {value}
          </p>
          {subtitle && <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>}
        </div>
        {Icon && (
          <div
            className={`shrink-0 rounded-xl p-2.5 ring-1 ${accents[accent] || accents.navy}`}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
      </div>
    </div>
  );
}

export function Badge({ children, variant = "slate" }) {
  const variants = {
    slate: "bg-slate-100 text-slate-700 ring-slate-200/80",
    navy: "bg-navy-50 text-navy-800 ring-navy-100",
    teal: "bg-teal-50 text-teal-800 ring-teal-200/70",
    blue: "bg-sky-50 text-sky-800 ring-sky-200/70",
    green: "bg-emerald-50 text-emerald-800 ring-emerald-200/70",
    amber: "bg-amber-50 text-amber-800 ring-amber-200/70",
    red: "bg-rose-50 text-rose-800 ring-rose-200/70",
    purple: "bg-indigo-50 text-indigo-800 ring-indigo-200/70",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        variants[variant] || variants.slate
      }`}
    >
      {children}
    </span>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center">
      {Icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-teal-600 shadow-sm ring-1 ring-slate-200">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title = "Confirm Action",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="fixed inset-0 bg-navy-950/50 backdrop-blur-[2px]"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md animate-fade-in rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <h3 id="confirm-dialog-title" className="text-base font-bold text-navy-900">
          {title}
        </h3>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">{message}</p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors ${
              destructive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-navy-900 hover:bg-navy-800"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
