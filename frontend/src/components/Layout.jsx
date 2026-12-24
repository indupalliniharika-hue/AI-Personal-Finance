import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  MessageSquare,
  Wallet,
  HeartPulse,
  GitCompareArrows,
  Globe,
  Menu,
  X,
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/chat", label: "AI Chat", icon: MessageSquare },
  { to: "/budget", label: "Budget Planner", icon: Wallet },
  { to: "/health-score", label: "Health Score", icon: HeartPulse },
  { to: "/compare", label: "Compare", icon: GitCompareArrows },
];

export default function Layout({ children }) {
  const { languages, preferredLanguage, setPreferredLanguage } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
      isActive
        ? "bg-brand-600 text-white shadow-sm"
        : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
    }`;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside
        className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white"
        aria-label="Sidebar navigation"
      >
        <div className="flex items-center gap-2.5 px-5 h-16 border-b border-slate-200">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white font-bold text-sm">
            PF
          </div>
          <div className="leading-tight">
            <p className="text-sm font-bold text-slate-900">FinExplainer AI</p>
            <p className="text-[11px] text-slate-500">Personal Finance Guide</p>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={navLinkClass}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-4">
          <label htmlFor="sidebar-lang-select" className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 mb-1.5">
            <Globe className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            Explanation Language
          </label>
          <select
            id="sidebar-lang-select"
            value={preferredLanguage}
            onChange={(e) => setPreferredLanguage(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800 focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
          >
            {languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.name} ({lang.native_name})
              </option>
            ))}
          </select>
          <p className="mt-2 text-[11px] text-slate-500">
            Educational tool only. Not professional financial or credit advice.
          </p>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="no-print lg:hidden sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 h-14">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <span className="text-sm font-bold text-slate-900">FinExplainer AI</span>
        </div>
        <select
          aria-label="Explanation Language"
          value={preferredLanguage}
          onChange={(e) => setPreferredLanguage(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
        >
          {languages.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.name}
            </option>
          ))}
        </select>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print lg:hidden fixed inset-0 z-30 flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <nav
            className="relative z-40 w-64 max-w-[80vw] bg-white h-full p-3 pt-16 space-y-1 shadow-xl"
            aria-label="Mobile navigation"
          >
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={navLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      )}

      {/* Main Content */}
      <main
        id="main-content"
        className="flex-1 lg:pl-64 min-w-0"
        tabIndex={-1}
      >
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
