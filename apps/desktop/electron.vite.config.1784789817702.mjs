// electron.vite.config.ts
import { resolve } from "node:path";
import { defineConfig, loadEnv } from "electron-vite";
import react from "@vitejs/plugin-react";
var __electron_vite_injected_dirname = "C:\\Users\\Kevin GREGOIRE\\Desktop\\Projets en cours\\Orrbit\\apps\\desktop";
var electron_vite_config_default = defineConfig(({ mode }) => {
  const repoRoot = resolve(__electron_vite_injected_dirname, "../..");
  const env = loadEnv(mode, repoRoot, "VITE_");
  const apiUrl = env.VITE_API_URL ?? "http://localhost:4000";
  const socketUrl = env.VITE_SOCKET_URL ?? apiUrl;
  const backend = env.VITE_ORRBIT_BACKEND ?? "local";
  return {
    envDir: repoRoot,
    envPrefix: ["VITE_"],
    main: {
      build: {
        outDir: "out/main",
        rollupOptions: {
          input: { index: resolve(__electron_vite_injected_dirname, "src/main/index.ts") }
        }
      }
    },
    preload: {
      build: {
        outDir: "out/preload",
        rollupOptions: {
          input: { index: resolve(__electron_vite_injected_dirname, "src/preload/index.ts") }
        }
      }
    },
    renderer: {
      root: resolve(__electron_vite_injected_dirname, "src/renderer"),
      publicDir: resolve(__electron_vite_injected_dirname, "public"),
      define: {
        "import.meta.env.VITE_API_URL": JSON.stringify(apiUrl),
        "import.meta.env.VITE_SOCKET_URL": JSON.stringify(socketUrl),
        "import.meta.env.VITE_ORRBIT_BACKEND": JSON.stringify(backend)
      },
      build: {
        outDir: "out/renderer",
        rollupOptions: {
          input: { index: resolve(__electron_vite_injected_dirname, "src/renderer/index.html") }
        }
      },
      resolve: {
        alias: {
          "@renderer": resolve(__electron_vite_injected_dirname, "src/renderer/src")
        }
      },
      server: {
        port: 5173,
        strictPort: true
      },
      plugins: [react()]
    }
  };
});
export {
  electron_vite_config_default as default
};
