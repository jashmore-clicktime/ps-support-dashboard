import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { fetchHealth } from "./api.ts";
import { Overview } from "./pages/Overview.tsx";
import { InstanceDetail } from "./pages/InstanceDetail.tsx";

export function App() {
  const [mode, setMode] = useState<"mock" | "prismatic" | "loading">("loading");

  useEffect(() => {
    fetchHealth()
      .then((h) => setMode(h.mode))
      .catch(() => setMode("mock"));
  }, []);

  return (
    <BrowserRouter>
      <div className="app">
        <header className="topbar">
          <div className="topbar__brand">
            <span className="topbar__logo">CT</span>
            <div>
              <div className="topbar__title">Integration Support Dashboard</div>
              <div className="topbar__subtitle">
                Prismatic integration health &amp; triage
              </div>
            </div>
          </div>
          {mode !== "loading" && (
            <div
              className={`topbar__env topbar__env--${mode}`}
              title={
                mode === "mock"
                  ? "Using local mock data — set PRISMATIC_REFRESH_TOKEN in .env for live data"
                  : "Connected to Prismatic"
              }
            >
              {mode === "mock" ? "Mock data" : "Live · Prismatic"}
            </div>
          )}
        </header>
        <main className="content">
          <Routes>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<Overview />} />
            <Route path="/instance/:id" element={<InstanceDetail />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
