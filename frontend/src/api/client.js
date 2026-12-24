import axios from "axios";

// Never store secrets in frontend code. Use VITE_API_BASE_URL for production deployment.
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.trim() || "http://127.0.0.1:8000";

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
});

export function getApiErrorMessage(err, fallback = "Something went wrong. Please try again.") {
  if (err?.response?.data?.detail) {
    return String(err.response.data.detail);
  }
  if (err?.response?.data?.message) {
    return String(err.response.data.message);
  }
  if (err?.message === "Network Error") {
    return `Cannot reach the backend server at ${API_BASE_URL}. Make sure FastAPI is running.`;
  }
  return err?.message || fallback;
}

export function formatMoney(value, currency = "INR") {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "Not available";
  }
  const num = Number(value);
  const prefix =
    currency === "INR" ? "₹" : currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : `${currency} `;
  return `${prefix}${num.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

// Health & languages
export const fetchHealth = () => api.get("/health").then((r) => r.data);
export const fetchLanguages = () => api.get("/languages").then((r) => r.data);

// Documents
export const fetchDocuments = () => api.get("/documents").then((r) => r.data);
export const fetchDocumentDetails = (filename) =>
  api.get(`/documents/${encodeURIComponent(filename)}`).then((r) => r.data);
export const uploadSingleDocument = (file) => {
  const fd = new FormData();
  fd.append("file", file);
  return api.post("/upload", fd).then((r) => r.data);
};
export const uploadMultipleDocuments = (files) => {
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  return api.post("/upload/multiple", fd).then((r) => r.data);
};
export const deleteDocument = (filename) =>
  api.delete(`/documents/${encodeURIComponent(filename)}`).then((r) => r.data);
export const fetchSummaryHistory = (filename) =>
  api.get(`/documents/${encodeURIComponent(filename)}/summaries`).then((r) => r.data);

// Extraction, Summary, Financial Info, Compare, Report
export const extractDocument = (filename) =>
  api.post(`/extract/${encodeURIComponent(filename)}`).then((r) => r.data);
export const summarizeDocument = (filename, language = "en") =>
  api.post(`/summarize/${encodeURIComponent(filename)}`, null, { params: { language } }).then((r) => r.data);
export const extractFinancialInfo = (filename, useAi = true) =>
  api.post(`/financial-info/${encodeURIComponent(filename)}`, null, { params: { use_ai: useAi } }).then((r) => r.data);
export const compareDocuments = (firstFilename, secondFilename, useAi = true) =>
  api
    .post("/compare", { first_filename: firstFilename, second_filename: secondFilename }, { params: { use_ai: useAi } })
    .then((r) => r.data);
export const getReportDownloadUrl = (filename, { useAi = true, language = "en" } = {}) =>
  `${API_BASE_URL}/report/${encodeURIComponent(filename)}?use_ai=${useAi}&language=${encodeURIComponent(language)}`;

// Multilingual & TTS
export const detectDocumentLanguage = (filename) =>
  api.post(`/detect-language/${encodeURIComponent(filename)}`).then((r) => r.data);
export const translateDocument = (filename, targetLanguage) =>
  api.post(`/translate/${encodeURIComponent(filename)}`, { target_language: targetLanguage }).then((r) => r.data);
export const explainTerm = (term, language = "en", context = "") =>
  api.post("/explain-term", { term, language, context }).then((r) => r.data);
export const prepareTTS = (filename, payload = {}) =>
  api.post(`/tts/prepare/${encodeURIComponent(filename)}`, payload).then((r) => r.data);

// Multilingual RAG Chat
export const askQuestion = (filename, { question, topK = 4, additionalFilenames = [], responseLanguage = null }) =>
  api
    .post(`/ask/${encodeURIComponent(filename)}`, {
      question,
      top_k: topK,
      additional_filenames: additionalFilenames,
      response_language: responseLanguage,
    })
    .then((r) => r.data);
export const fetchChatHistory = (filename, limit = 50) =>
  api.get(`/chat/history/${encodeURIComponent(filename)}`, { params: { limit } }).then((r) => r.data);

// Budget, Health Score & Dashboard
export const fetchDashboardOverview = (profileId = "default") =>
  api.get("/dashboard/overview", { params: { profile_id: profileId } }).then((r) => r.data);
export const fetchBudgetCategories = () => api.get("/budget/categories").then((r) => r.data);
export const fetchBudgetOverview = (profileId = "default") =>
  api.get("/budget/overview", { params: { profile_id: profileId } }).then((r) => r.data);
export const extractBudgetFromDoc = (filename, useAi = true) =>
  api.post(`/budget/extract/${encodeURIComponent(filename)}`, null, { params: { use_ai: useAi } }).then((r) => r.data);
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
