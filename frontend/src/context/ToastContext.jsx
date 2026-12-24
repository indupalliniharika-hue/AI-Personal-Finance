import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

const ToastContext = createContext({
  notify: () => {},
  notifications: [],
  unreadCount: 0,
  markAllRead: () => {},
  clearNotifications: () => {},
});

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(({ type = "info", title = "", message }) => {
    if (!message) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry = {
      id,
      type,
      title,
      message,
      timestamp: new Date().toISOString(),
    };

    // Add to transient toast stack
    setToasts((prev) => [entry, ...prev].slice(0, 4));
    // Add to notification centre log (real processing events only)
    setNotifications((prev) => [entry, ...prev].slice(0, 25));
    setUnreadCount((c) => c + 1);

    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, type === "error" ? 6000 : 4000);
  }, []);

  const markAllRead = useCallback(() => setUnreadCount(0), []);
  const clearNotifications = useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
  }, []);

  const toastStyles = {
    success: "border-teal-200 bg-white text-slate-900",
    error: "border-rose-200 bg-white text-slate-900",
    warning: "border-amber-200 bg-white text-slate-900",
    info: "border-slate-200 bg-white text-slate-900",
  };
  const iconColors = {
    success: "text-teal-600",
    error: "text-rose-600",
    warning: "text-amber-600",
    info: "text-navy-600",
  };

  return (
    <ToastContext.Provider
      value={{ notify, notifications, unreadCount, markAllRead, clearNotifications }}
    >
      {children}

      {/* Floating Toast Container */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="no-print fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      >
        {toasts.map((t) => {
          const Icon =
            t.type === "success"
              ? CheckCircle2
              : t.type === "error" || t.type === "warning"
              ? AlertCircle
              : Info;
          return (
            <div
              key={t.id}
              role={t.type === "error" ? "alert" : "status"}
              className={`pointer-events-auto animate-fade-in flex items-start gap-3 rounded-xl border p-3.5 shadow-card-hover ${
                toastStyles[t.type] || toastStyles.info
              }`}
            >
              <Icon
                className={`h-5 w-5 shrink-0 mt-0.5 ${iconColors[t.type] || iconColors.info}`}
                aria-hidden="true"
              />
              <div className="flex-1 min-w-0 text-sm">
                {t.title && <p className="font-semibold text-slate-900">{t.title}</p>}
                <p className="text-slate-600 text-xs leading-relaxed break-words">{t.message}</p>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="rounded p-0.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
