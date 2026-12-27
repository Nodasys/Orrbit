import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "electron-vite";

export default defineConfig(({ mode }) => {
  const repoRoot = resolve(__dirname, "../..");
  const env = loadEnv(mode, repoRoot, "VITE_");

  const apiUrl = env.VITE_API_URL ?? "https://vmi3475237.contaboserver.net";
  const socketUrl = env.VITE_SOCKET_URL ?? apiUrl;
  const backend = env.VITE_ORRBIT_BACKEND ?? "remote";

  return {
    envDir: repoRoot,
    envPrefix: ["VITE_"],
    main: {
      build: {
        outDir: "out/main",
        rollupOptions: {
          input: { index: resolve(__dirname, "src/main/index.ts") },
        },
      },
    },
    preload: {
      build: {
        outDir: "out/preload",
        rollupOptions: {
          input: { index: resolve(__dirname, "src/preload/index.ts") },
          output: {
            format: "cjs",
            entryFileNames: "[name].cjs",
          },
        },
      },
    },
    renderer: {
      root: resolve(__dirname, "src/renderer"),
      publicDir: resolve(__dirname, "public"),
      base: "./",
      define: {
        "import.meta.env.VITE_API_URL": JSON.stringify(apiUrl),
        "import.meta.env.VITE_SOCKET_URL": JSON.stringify(socketUrl),
        "import.meta.env.VITE_ORRBIT_BACKEND": JSON.stringify(backend),
      },
      // Function names stay readable in error reports even though the code is minified.
      esbuild: { keepNames: true },
      build: {
        outDir: "out/renderer",
        // Smaller to read and parse at every start (it was shipped unminified).
        minify: "esbuild",
        rollupOptions: {
          input: { index: resolve(__dirname, "src/renderer/index.html") },
        },
      },
      resolve: {
        alias: {
          "@renderer": resolve(__dirname, "src/renderer/src"),
        },
      },
      server: {
        // Windows resolves localhost to 127.0.0.1. Vite's default ::1-only bind leaves Electron on a black window.
        // The page is still opened as localhost: the API allows that origin, not 127.0.0.1.
        host: "127.0.0.1",
        port: 5173,
        strictPort: true,
      },
      plugins: [
        react(),
        {
          name: "orrbit-dev-csp",
          apply: "serve",
          transformIndexHtml(html) {
            // The dev server injects an inline React refresh script. The packaged meta policy blocks it.
            return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>\s*/i, "");
          },
        },
      ],
    },
  };
});
