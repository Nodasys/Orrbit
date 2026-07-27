import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./lib/i18n.js";
import "./styles.css";
import { SafeModeBanner } from "./components/SafeModeBanner.js";

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

createRoot(container).render(
  <StrictMode>
    <SafeModeBanner />
    <App />
  </StrictMode>,
);
