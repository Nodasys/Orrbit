import { createWebBridge } from "./bridge.js";

// Installed before the app's own modules run: they read window.orrbit at load.
window.orrbit = createWebBridge();

// Installable and quick to load again: the service worker only keeps the app's own files.
// Not on the dev server, whose files change all the time.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener(
    "load",
    () => {
      void navigator.serviceWorker
        .register("/app/sw.js", { scope: "/app/" })
        .catch(() => undefined);
    },
    { once: true },
  );
}
