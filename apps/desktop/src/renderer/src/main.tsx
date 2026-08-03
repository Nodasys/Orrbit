import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./lib/i18n.js";
import "./styles.css";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { SafeModeBanner } from "./components/SafeModeBanner.js";

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

void window.orrbit.diagnostics.logStartup({
  process: "renderer",
  stage: "renderer_startup",
  outcome: "started",
  durationMs: 0,
});

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <SafeModeBanner />
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
