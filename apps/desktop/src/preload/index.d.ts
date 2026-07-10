import type { UserDTO, AuthTokensDTO } from "@orrbit/shared";
import type {
  AppMetadata,
  MachineSettings,
} from "./bridge-types.js";

/** Session payload persisted by the main process. */
export interface OrrbitSession {
  user: UserDTO;
  tokens: AuthTokensDTO;
  sessionId: string;
}

export interface OrrbitBridgeApi {
  platform: NodeJS.Platform;
  openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  session: {
    get: () => Promise<OrrbitSession | null>;
    set: (data: OrrbitSession) => Promise<void>;
    clear: () => Promise<void>;
  };
  settings: {
    get: () => Promise<MachineSettings>;
    set: (patch: Partial<MachineSettings>) => Promise<MachineSettings>;
    reset: () => Promise<MachineSettings>;
  };
  app: {
    metadata: () => Promise<AppMetadata>;
    clearCache: () => Promise<void>;
  };
  presence: {
    getSystemIdleTime: () => Promise<number>;
  };
  shell: {
    openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  };
}

declare global {
  interface Window {
    orrbit: OrrbitBridgeApi;
  }
}

export {};
