import axios from "axios";

// Default to same-origin "/api" in both development (Vite proxy) and production (Vercel rewrite).
// This keeps HttpOnly auth cookies and double-submit CSRF cookies strictly first-party.
// Override with VITE_API_BASE_URL only if hosting behind a custom API gateway/reverse proxy.
const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim();
export const API_BASE_URL = configuredBase
  ? configuredBase.replace(/\/+$/, "")
  : "/api";

export const BACKEND_DISPLAY_URL = configuredBase || "/api";

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  withCredentials: true, // Send HttpOnly JWT access cookie + CSRF cookie
});

function readCookie(name) {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=").slice(1).join("=")) : "";
}

// Automatically attach double-submit CSRF header on state-changing requests
api.interceptors.request.use((config) => {
  const method = (config.method || "get").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = readCookie("csrf_token");
    if (csrf) {
      config.headers = config.headers || {};
      config.headers["X-CSRF-Token"] = csrf;
    }
  }
  return config;
});

// Notify AuthContext when an API returns 401 on a protected endpoint
let onUnauthorizedCallback = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || "";
    const isAuthEndpoint =
      url.startsWith("/auth/login") ||
      url.startsWith("/auth/register") ||
      url.startsWith("/auth/me") ||
      url.startsWith("/auth/logout");
    if (status === 401 && !isAuthEndpoint && typeof onUnauthorizedCallback === "function") {
      onUnauthorizedCallback();
    }
    return Promise.reject(error);
  }
);

export function isBackendConnectionError(err) {
  if (!err) return false;
  if (err.response?.data?.proxy_error === true) return true;
  if (err.response) return false; // Backend responded (HTTP 4xx/5xx), so it IS reachable
  return (
    err.code === "ERR_NETWORK" ||
    err.code === "ECONNABORTED" ||
    err.message === "Network Error" ||
    !err.response
  );
}

export function getApiErrorMessage(err, fallback = "Something went wrong. Please try again.") {
  const status = err?.response?.status;
  const data = err?.response?.data;
  const reqUrl = err?.config?.url ? `${err.config.baseURL || ""}${err.config.url}` : "";

  if (data?.proxy_error === true && data?.detail) {
    return String(data.detail);
  }
  if (data?.detail) {
    return String(data.detail);
  }
  if (data?.message) {
    return String(data.message);
  }
  if (isBackendConnectionError(err)) {
    return import.meta.env.DEV
      ? `Cannot reach the backend server via ${BACKEND_DISPLAY_URL}. Ensure the API server is running and click Retry.`
      : "Cannot reach the backend service right now. Please wait a moment and click Retry.";
  }
  if (status === 500 && (data === "" || data === null || data === undefined)) {
    return import.meta.env.DEV
      ? `HTTP 500 (empty response) from ${reqUrl || API_BASE_URL}. Confirm the backend server behind the /api proxy is running.`
      : "The server encountered an unexpected error. Please try again in a moment.";
  }
  if (status) {
    return `HTTP ${status} error${reqUrl ? ` on ${reqUrl}` : ""}: ${err?.message || fallback}`;
  }
  return err?.message || fallback;
}

export function formatMoney(value, currency = "INR") {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "Not available";
  }
  const num = Number(value);
  const prefix =
    currency === "INR"
      ? "₹"
      : currency === "USD"
      ? "$"
      : currency === "EUR"
      ? "€"
      : currency === "GBP"
      ? "£"
      : `${currency} `;
  return `${prefix}${num.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// Health & languages
export const fetchHealth = () => api.get("/health").then((r) => r.data);
export const fetchLanguages = () => api.get("/languages").then((r) => r.data);

// Authentication (HttpOnly JWT Cookie + CSRF double-submit header)
export const registerAccount = ({ fullName, email, password, confirmPassword }) =>
  api
    .post("/auth/register", {
      full_name: fullName,
      email,
      password,
      confirm_password: confirmPassword,
    })
    .then((r) => r.data);
export const loginAccount = ({ email, password }) =>
  api.post("/auth/login", { email, password }).then((r) => r.data);
export const fetchCurrentUser = () => api.get("/auth/me").then((r) => r.data);
export const logoutAccount = () => api.post("/auth/logout").then((r) => r.data);

// Documents
export const fetchDocuments = () => api.get("/documents").then((r) => r.data);
export const fetchDocumentDetails = (filename) =>
  api.get(`/documents/${encodeURIComponent(filename)}`).then((r) => r.data);
export const uploadSingleDocument = (file, onUploadProgress) => {
  const fd = new FormData();
  fd.append("file", file);
  return api.post("/upload", fd, { onUploadProgress }).then((r) => r.data);
};
export const uploadMultipleDocuments = (files, onUploadProgress) => {
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  return api.post("/upload/multiple", fd, { onUploadProgress }).then((r) => r.data);
};
export const deleteDocument = (filename) =>
  api.delete(`/documents/${encodeURIComponent(filename)}`).then((r) => r.data);
export const fetchSummaryHistory = (filename) =>
  api.get(`/documents/${encodeURIComponent(filename)}/summaries`).then((r) => r.data);

// Extraction, Summary, Financial Info, Compare, Report
export const extractDocument = (filename) =>
  api.post(`/extract/${encodeURIComponent(filename)}`).then((r) => r.data);
export const summarizeDocument = (filename, language = "en", style = "detailed") =>
  api
    .post(`/summarize/${encodeURIComponent(filename)}`, null, {
      params: { language, style },
    })
    .then((r) => r.data);
export const extractFinancialInfo = (filename, useAi = true) =>
  api
    .post(`/financial-info/${encodeURIComponent(filename)}`, null, { params: { use_ai: useAi } })
    .then((r) => r.data);
export const compareDocuments = (firstFilename, secondFilename, useAi = true) =>
  api
    .post(
      "/compare",
      { first_filename: firstFilename, second_filename: secondFilename },
      { params: { use_ai: useAi } }
    )
    .then((r) => r.data);
export const getReportDownloadUrl = (filename, { useAi = true, language = "en" } = {}) =>
  `${API_BASE_URL}/report/${encodeURIComponent(filename)}?use_ai=${useAi}&language=${encodeURIComponent(language)}`;

// Multilingual & TTS
export const detectDocumentLanguage = (filename) =>
  api.post(`/detect-language/${encodeURIComponent(filename)}`).then((r) => r.data);
export const translateDocument = (filename, targetLanguage) =>
  api
    .post(`/translate/${encodeURIComponent(filename)}`, { target_language: targetLanguage })
    .then((r) => r.data);
export const explainTerm = (term, language = "en", context = "") =>
  api.post("/explain-term", { term, language, context }).then((r) => r.data);
export const prepareTTS = (filename, payload = {}) =>
  api.post(`/tts/prepare/${encodeURIComponent(filename)}`, payload).then((r) => r.data);
export const prepareExplanationSegments = (summary, language = "en") =>
  api.post("/tts/explanation-segments", { summary, language }).then((r) => r.data);
export const synthesizeSpeech = async ({ text, language = "en", speed = 1.0, voice = null }) => {
  const response = await api.post(
    "/tts/synthesize",
    { text, language, speed, voice },
    { responseType: "blob", timeout: 90000 }
  );
  return {
    blob: response.data,
    engine: response.headers?.["x-tts-engine"] || "unknown",
    voice: response.headers?.["x-tts-voice"] || "",
    language: response.headers?.["x-tts-language"] || language,
  };
};

// Multilingual RAG Chat
export const askQuestion = (
  filename,
  { question, topK = 4, additionalFilenames = [], responseLanguage = null }
) =>
  api
    .post(`/ask/${encodeURIComponent(filename)}`, {
      question,
      top_k: topK,
      additional_filenames: additionalFilenames,
      response_language: responseLanguage,
    })
    .then((r) => r.data);
export const fetchChatHistory = (filename, limit = 50) =>
  api
    .get(`/chat/history/${encodeURIComponent(filename)}`, { params: { limit } })
    .then((r) => r.data);
export const clearChatHistory = (filename) =>
  api.delete(`/chat/history/${encodeURIComponent(filename)}`).then((r) => r.data);

// Budget, Health Score & Dashboard
export const fetchDashboardOverview = (profileId = "default") =>
  api.get("/dashboard/overview", { params: { profile_id: profileId } }).then((r) => r.data);
export const fetchBudgetCategories = () => api.get("/budget/categories").then((r) => r.data);
export const fetchBudgetOverview = (profileId = "default") =>
  api.get("/budget/overview", { params: { profile_id: profileId } }).then((r) => r.data);
export const extractBudgetFromDoc = (filename, useAi = true) =>
  api
    .post(`/budget/extract/${encodeURIComponent(filename)}`, null, { params: { use_ai: useAi } })
    .then((r) => r.data);
export const createBudgetEntry = (payload, profileId = "default") =>
  api.post("/budget/entries", payload, { params: { profile_id: profileId } }).then((r) => r.data);
export const updateBudgetEntry = (entryId, payload) =>
  api.put(`/budget/entries/${encodeURIComponent(entryId)}`, payload).then((r) => r.data);
export const deleteBudgetEntry = (entryId) =>
  api.delete(`/budget/entries/${encodeURIComponent(entryId)}`).then((r) => r.data);
export const saveBudgetPlan = (payload, profileId = "default") =>
  api.put("/budget/plan", payload, { params: { profile_id: profileId } }).then((r) => r.data);
export const fetchHealthScore = (profileId = "default") =>
  api.get("/financial-health-score", { params: { profile_id: profileId } }).then((r) => r.data);
