import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Loader2, LogIn, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getApiErrorMessage } from "../api/client";
import { AlertBanner } from "../components/UI";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const { notify } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const fromLocation = location.state?.from;
  const redirectTo = fromLocation?.pathname
    ? `${fromLocation.pathname}${fromLocation.search || ""}`
    : "/dashboard";

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await login({ email: email.trim(), password });
      notify({
        type: "success",
        title: "Welcome Back",
        message: `Signed in as ${res?.user?.full_name || email.trim()}.`,
      });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, "Invalid email or password."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-navy-950 via-navy-900 to-teal-800 p-12 text-white relative overflow-hidden">
        <div className="pointer-events-none absolute -top-20 -right-20 h-80 w-80 rounded-full bg-teal-400/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-80 w-80 rounded-full bg-purple-600/20 blur-3xl" aria-hidden="true" />

        <Link to="/" className="relative flex items-center gap-3 w-fit">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-purple-500 text-navy-950 shadow-md">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-extrabold tracking-tight">FinExplainer AI</p>
            <p className="text-[11px] text-teal-200">Personal Finance Document Explainer</p>
          </div>
        </Link>

        <div className="relative max-w-md space-y-4">
          <h1 className="text-3xl font-extrabold leading-tight">
            Understand Your Financial Documents. In Your Own Language.
          </h1>
          <p className="text-sm text-slate-200/90 leading-relaxed">
            Sign in to access your private documents, AI summaries, multilingual voice explanations, chat history, budget planner, and health score.
          </p>
          <div className="pt-2 flex items-center gap-2 text-xs text-teal-200">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Protected with Argon2id password hashing &amp; HttpOnly JWT cookies.</span>
          </div>
        </div>

        <p className="relative text-xs text-slate-300/75">
          Educational financial document assistant only.
        </p>
      </div>

      {/* Right Login Form */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden flex items-center gap-2.5 justify-center mb-2">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-teal-600 text-white">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="text-base font-extrabold text-navy-900">FinExplainer AI</span>
            </Link>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-7 sm:p-8 shadow-card space-y-5">
            <div>
              <h2 className="text-2xl font-bold text-navy-900">Sign in to your account</h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter your email and password to continue.
              </p>
            </div>

            {error && <AlertBanner type="error" message={error} onDismiss={() => setError("")} />}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-navy-900 mb-1.5">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-navy-900 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-3.5 pr-11 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-navy-900"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60 transition-colors shadow-sm"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Signing in...
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    Login
                  </>
                )}
              </button>
            </form>

            <p className="text-center text-sm text-slate-600 pt-2 border-t border-slate-100">
              Don't have an account?{" "}
              <Link
                to="/register"
                state={location.state}
                className="font-semibold text-teal-700 hover:underline"
              >
                Create an account
              </Link>
            </p>
          </div>

          <p className="text-center text-xs text-slate-500">
            <Link to="/" className="hover:text-navy-900 underline">
              ← Back to Home
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
