import { existsSync, readFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

/**
 * The web client: the desktop app's interface, built for browsers and served
 * by the Orrbit server itself at /app/. It talks to the server that serves it.
 *
 *   npx vite build --config vite.web.config.ts     → out/web
 *   npx vite --config vite.web.config.ts           → http://localhost:5180/app/
 *     (the dev server forwards /api, /socket.io and /health to ORRBIT_WEB_API, default :4000)
 */
/** The web client ships with the desktop app's interface, so it carries its version. */
const desktopVersion = (
  JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")) as { version: string }
).version;

export default defineConfig(({ mode }) => {
  const repoRoot = resolve(__dirname, "../..");
  const env = loadEnv(mode, repoRoot, "VITE_");
  const api = process.env.ORRBIT_WEB_API ?? "http://127.0.0.1:4000";
  return {
    root: resolve(__dirname, "src/renderer"),
    base: "/app/",
    publicDir: resolve(__dirname, "public"),
    envDir: repoRoot,
    define: {
      "import.meta.env.VITE_ORRBIT_TARGET": JSON.stringify("web"),
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(env.VITE_APP_VERSION ?? desktopVersion),
    },
    esbuild: { keepNames: true },
    build: {
      outDir: resolve(__dirname, "out/web"),
      emptyOutDir: true,
      minify: "esbuild",
      rollupOptions: { input: { index: resolve(__dirname, "src/renderer/web.html") } },
    },
    resolve: { alias: { "@renderer": resolve(__dirname, "src/renderer/src") } },
    server: {
      host: "127.0.0.1",
      port: 5180,
      strictPort: true,
      proxy: {
        "/api": { target: api, changeOrigin: false },
        "/socket.io": { target: api, ws: true },
        "/health": { target: api },
      },
    },
    plugins: [
      react(),
      {
        name: "orrbit-web-index",
        apply: "build",
        // Served as /app/index.html.
        closeBundle() {
          const page = resolve(__dirname, "out/web/web.html");
          if (existsSync(page)) renameSync(page, resolve(__dirname, "out/web/index.html"));
        },
      },
      {
        name: "orrbit-web-dev",
        apply: "serve",
        transformIndexHtml(html) {
          return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>\s*/i, "");
        },
      },
    ],
  };
});
