import { createWebBridge } from "./bridge.js";

// Installed before the app's own modules run: they read window.orrbit at load.
window.orrbit = createWebBridge();
