import { create } from "zustand";
import {
  type ConnectionPhase,
  type ConnectionSnapshot,
  connectionManager,
} from "../lib/connection-manager.js";

interface ConnectionState extends ConnectionSnapshot {
  hydrate: () => () => void;
  retryNow: () => Promise<void>;
}

export type ConnectionStatus = ConnectionPhase;

export const useConnectionStore = create<ConnectionState>((set) => ({
  phase: "initializing",
  apiReachable: true,
  socketConnected: false,
  sessionValid: true,
  retryCount: 0,
  attemptId: 0,
  lastConnectedAt: null,
  lastDisconnectReason: null,
  lastError: null,
  lastSyncAt: null,
  manualRecoveryInFlight: false,
  nextRetryMs: null,
  syncInFlight: false,

  hydrate() {
    return connectionManager.subscribe((snapshot) => {
      set(snapshot);
    });
  },

  async retryNow() {
    await connectionManager.recoverNow();
  },
}));

/** @deprecated Use useConnectionStore phase directly. */
export function useLegacyConnectionStatus(): ConnectionPhase {
  return useConnectionStore((state) => state.phase);
}
