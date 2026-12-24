import React from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import DocumentsPage from "./pages/DocumentsPage";
import DocumentDetailPage from "./pages/DocumentDetailPage";
import ChatPage from "./pages/ChatPage";
import BudgetPage from "./pages/BudgetPage";
import HealthScorePage from "./pages/HealthScorePage";
import ComparePage from "./pages/ComparePage";

export default function App() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* Protected Workspace Routes */}
      <Route
        path="/dashboard"
        element={<ProtectedRoute><Layout><DashboardPage /></Layout></ProtectedRoute>}
      />
      <Route
        path="/documents"
        element={<ProtectedRoute><Layout><DocumentsPage /></Layout></ProtectedRoute>}
      />
      <Route
        path="/documents/:filename"
        element={<ProtectedRoute><Layout><DocumentDetailPage /></Layout></ProtectedRoute>}
      />
      <Route
        path="/chat"
        element={<ProtectedRoute><Layout><ChatPage /></Layout></ProtectedRoute>}
      />
      <Route
        path="/budget"
        element={<ProtectedRoute><Layout><BudgetPage /></Layout></ProtectedRoute>}
      />
      <Route
        path="/health-score"
        element={<ProtectedRoute><Layout><HealthScorePage /></Layout></ProtectedRoute>}
      />
      <Route
        path="/compare"
        element={<ProtectedRoute><Layout><ComparePage /></Layout></ProtectedRoute>}
      />
    </Routes>
  );
}
