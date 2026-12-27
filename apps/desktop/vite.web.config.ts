import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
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

/** What a browser needs to install the web client as an app of its own. */
function webManifest(version: string) {
  return {
    id: "/app/",
    name: "Orrbit",
    short_name: "Orrbit",
    description: "Orrbit in its own window.",
    start_url: "/app/",
    scope: "/app/",
    display: "standalone",
    background_color: "#0b0d12",
    theme_color: "#0b0d12",
    version,
    icons: [
      { src: "/app/icons/256.png", sizes: "256x256", type: "image/png", purpose: "any" },
      { src: "/app/icons/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}

export default defineConfig(({ command, mode }) => {
  // The web client always builds for production: the repository's .env sets
  // NODE_ENV=development for the API, and test runners set NODE_ENV=test; either would make a
  // development build (React's development build, DEV code paths) that is slower and bigger.
  if (command === "build") {
    process.env.NODE_ENV = "production";
    process.env.VITE_USER_NODE_ENV = "";
  }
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
        closeBundle() {
          const out = resolve(__dirname, "out/web");
          // Served as /app/index.html.
          const page = resolve(out, "web.html");
          if (existsSync(page)) renameSync(page, resolve(out, "index.html"));
          // Installable: a manifest, its icons and the service worker (src/renderer/web-sw.js).
          mkdirSync(resolve(out, "icons"), { recursive: true });
          for (const size of [256, 512]) {
            copyFileSync(
              resolve(__dirname, `resources/icons/${size}x${size}.png`),
              resolve(out, `icons/${size}.png`),
            );
          }
          writeFileSync(
            resolve(out, "manifest.json"),
            `${JSON.stringify(webManifest(desktopVersion), null, 2)}\n`,
          );
          writeFileSync(
            resolve(out, "sw.js"),
            // One name per build: a deploy replaces the worker and clears the previous cache.
            readFileSync(resolve(__dirname, "src/renderer/web-sw.js"), "utf8").replace(
              "__ORRBIT_VERSION__",
              `${desktopVersion}-${Date.now().toString(36)}`,
            ),
          );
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
