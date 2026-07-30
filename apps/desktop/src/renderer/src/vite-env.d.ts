/// <reference types="vite/client" />
/// <reference path="../../preload/index.d.ts" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_SOCKET_URL?: string;
  readonly VITE_ORRBIT_BACKEND?: "local" | "raspberry" | "remote";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

export {};
