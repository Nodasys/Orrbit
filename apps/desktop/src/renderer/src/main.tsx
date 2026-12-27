import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./lib/i18n.js";
import "./styles.css";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { SafeModeBanner } from "./components/SafeModeBanner.js";
import { CrashReportPrompt } from "./components/settings/sections/CrashReportSections.js";
import { installRendererErrorReporting } from "./lib/crash-reports.js";

// Window chrome differs per OS (caption buttons drawn over the tab strip on Windows/Linux).
document.documentElement.dataset.platform = window.orrbit.platform;

// Only reserve room for caption buttons when the OS really draws them over the tab strip; when it
// falls back to a native title bar the reserve would leave an empty gap at the strip's right edge.
const captionOverlay = (
  navigator as Navigator & { windowControlsOverlay?: EventTarget & { visible: boolean } }
).windowControlsOverlay;
const syncCaptionOverlay = () => {
  document.documentElement.dataset.captionOverlay = captionOverlay?.visible ? "true" : "false";
};
syncCaptionOverlay();
captionOverlay?.addEventListener("geometrychange", syncCaptionOverlay);

installRendererErrorReporting();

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
      <CrashReportPrompt />
    </ErrorBoundary>
  </StrictMode>,
);
