/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_SOCKET_URL?: string;
  readonly VITE_ORRBIT_BACKEND?: "local" | "raspberry";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface OrrbitNotificationsBridge {
  setBadge: (payload: {
    hasUnread: boolean;
    importantCount: number;
  }) => Promise<{ ok: boolean }>;
  showDesktop: (payload: {
    title: string;
    body: string;
    notificationId: string;
    silent?: boolean;
  }) => Promise<{ ok: boolean; reason?: string }>;
  onClick: (listener: (payload: { notificationId: string }) => void) => () => void;
}

declare global {
  interface Window {
    orrbit: {
      notifications?: OrrbitNotificationsBridge;
      [key: string]: unknown;
    };
  }
}

export {};
