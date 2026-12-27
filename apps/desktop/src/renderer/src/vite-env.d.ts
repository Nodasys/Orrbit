/// <reference types="vite/client" />
/// <reference path="../../preload/index.d.ts" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_SOCKET_URL?: string;
  readonly VITE_ORRBIT_BACKEND?: "local" | "raspberry" | "remote";
  readonly VITE_ORRBIT_TARGET?: "desktop" | "web";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

export {};
