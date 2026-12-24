import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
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
  Search,
  Bell,
  Sparkles,
  Trash2,
  Home,
  LogOut,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { fetchDocuments, fetchHealth } from "../api/client";

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/chat", label: "AI Chat", icon: MessageSquare },
  { to: "/budget", label: "Budget Planner", icon: Wallet },
  { to: "/health-score", label: "Health Score", icon: HeartPulse },
  { to: "/compare", label: "Compare", icon: GitCompareArrows },
];

export default function Layout({ children }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { languages, preferredLanguage, setPreferredLanguage } = useLanguage();
  const { notifications, unreadCount, markAllRead, clearNotifications, notify } = useToast();

  const handleLogout = async () => {
    await logout();
    notify({ type: "info", title: "Logged Out", message: "You have been logged out securely." });
    navigate("/", { replace: true });
  };

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [docsCache, setDocsCache] = useState([]);
  const [systemStatus, setSystemStatus] = useState("checking"); // checking | ready | db_offline | backend_offline

  const searchRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    let active = true;
    const checkStatus = () => {
      fetchHealth()
        .then((h) => {
          if (!active) return;
          const dbOk = h?.services?.mongodb?.status === "connected";
          setSystemStatus(dbOk ? "ready" : "db_offline");
        })
        .catch(() => {
          if (active) setSystemStatus("backend_offline");
        });
    };
    checkStatus();
    const timer = window.setInterval(checkStatus, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Load documents on search focus
  const loadSearchDocs = () => {
    fetchDocuments()
      .then((res) => setDocsCache(res.documents || []))
      .catch(() => {});
  };

  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      setSearchResults(docsCache.slice(0, 5));
      return;
    }
    setSearchResults(
      docsCache
        .filter(
          (d) =>
            d.original_filename?.toLowerCase().includes(q) ||
            d.file_type?.toLowerCase().includes(q)
        )
        .slice(0, 6)
    );
  }, [searchQuery, docsCache]);

  // Close popovers on outside click
  useEffect(() => {
    const handleClick = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const navLinkClass = ({ isActive }) =>
    `group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 ${
      isActive
        ? "bg-teal-600/20 text-white ring-1 ring-teal-400/40 shadow-sm"
        : "text-slate-300 hover:bg-white/5 hover:text-white"
    }`;

  const statusPill = {
    checking: { dot: "bg-slate-400", text: "Checking...", cls: "bg-slate-100 text-slate-600" },
    ready: { dot: "bg-teal-500", text: "Connected", cls: "bg-teal-50 text-teal-800 ring-1 ring-teal-200/70" },
    db_offline: { dot: "bg-amber-500", text: "DB Offline", cls: "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70" },
    backend_offline: { dot: "bg-rose-500", text: "API Offline", cls: "bg-rose-50 text-rose-800 ring-1 ring-rose-200/70" },
  }[systemStatus];

  const renderSidebarContent = (onItemClick) => (
    <>
      <Link to="/" className="flex items-center gap-3 px-5 h-16 border-b border-white/10 hover:bg-white/5 transition-colors">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-600 text-navy-950 font-extrabold shadow-sm">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="leading-tight">
          <p className="text-sm font-bold text-white tracking-tight">FinExplainer AI</p>
          <p className="text-[11px] text-teal-300/90 font-medium">Smart Finance Assistant</p>
        </div>
      </Link>

      <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto" aria-label="Primary navigation">
        <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
          Workspace
        </p>
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={navLinkClass} onClick={onItemClick}>
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
          <p className="text-[11px] font-semibold text-teal-300">Educational Use Only</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300/90">
            Explanations and scores are grounded in your documents — never credit or investment advice.
          </p>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Navy Sidebar */}
      <aside
        className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-navy-900 shadow-xl"
        aria-label="Sidebar navigation"
      >
        {renderSidebarContent(undefined)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex flex-col w-72 max-w-[82vw] h-full bg-navy-900 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            {renderSidebarContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 min-w-0 flex flex-col">
        {/* Sticky Top Header */}
        <header className="no-print sticky top-0 z-40 h-16 border-b border-slate-200/80 bg-white/90 backdrop-blur-md flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-700 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            {/* Global Document Search */}
            <div ref={searchRef} className="relative flex-1 max-w-md">
              <label htmlFor="global-doc-search" className="sr-only">
                Search uploaded documents
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="global-doc-search"
                type="search"
                value={searchQuery}
                onFocus={() => {
                  setSearchOpen(true);
                  loadSearchDocs();
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search documents..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 transition-all"
              />

              {searchOpen && (
                <div className="absolute left-0 right-0 mt-1.5 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl z-50">
                  {searchResults.length > 0 ? (
                    searchResults.map((doc) => (
                      <button
                        key={doc.saved_filename}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery("");
                          navigate(`/documents/${encodeURIComponent(doc.saved_filename)}`);
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-50"
                      >
                        <FileText className="h-4 w-4 text-teal-600 shrink-0" aria-hidden="true" />
                        <span className="truncate font-medium text-slate-800 flex-1">
                          {doc.original_filename}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {doc.file_type}
                        </span>
                      </button>
                    ))
                  ) : (
                    <p className="px-3.5 py-2.5 text-xs text-slate-500">
                      {systemStatus === "backend_offline"
                        ? "Start backend to search documents."
                        : "No matching documents found."}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Live System Status Pill */}
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusPill.cls}`}
              title={
                systemStatus === "backend_offline"
                  ? "Cannot reach FastAPI backend on port 8000"
                  : systemStatus === "db_offline"
                  ? "FastAPI is running, MongoDB is unavailable"
                  : "Backend and MongoDB are healthy"
              }
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} aria-hidden="true" />
              {statusPill.text}
            </span>

            {/* Global Language Selector Pill */}
            <div className="relative flex items-center">
              <Globe
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-teal-600"
                aria-hidden="true"
              />
              <label htmlFor="header-lang-select" className="sr-only">
                Preferred explanation language
              </label>
              <select
                id="header-lang-select"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs font-medium text-navy-900 hover:border-teal-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 max-w-[140px] sm:max-w-[180px]"
              >
                {languages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.native_name})
                  </option>
                ))}
              </select>
            </div>

            {/* Notification Centre */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  if (!notifOpen) markAllRead();
                }}
                className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-navy-900 transition-colors"
                aria-label="Open notifications"
                aria-expanded={notifOpen}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-teal-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] animate-fade-in rounded-2xl border border-slate-200 bg-white shadow-2xl z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
                    <p className="text-xs font-bold uppercase tracking-wider text-navy-900">
                      Activity Notifications
                    </p>
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={clearNotifications}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" /> Clear
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-8 text-center text-xs text-slate-500">
                        No document processing events yet.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className="px-4 py-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-semibold ${
                                n.type === "error"
                                  ? "text-rose-700"
                                  : n.type === "success"
                                  ? "text-teal-700"
                                  : "text-navy-900"
                              }`}
                            >
                              {n.title || n.type.toUpperCase()}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(n.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-600 leading-relaxed">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            {/* User Profile + Logout */}
            {user && (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                <div className="hidden md:flex items-center gap-1.5 text-xs font-semibold text-navy-900 max-w-[140px]">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-900 text-white">
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="truncate" title={user.email}>
                    {user.full_name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Logout"
                  aria-label="Logout"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Main Content Area */}
        <main id="main-content" className="flex-1 min-w-0" tabIndex={-1}>
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
