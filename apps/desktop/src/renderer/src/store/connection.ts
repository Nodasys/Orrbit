import { create } from "zustand";
import { socketManager, type SocketState } from "../lib/socket.js";

export type ConnectionStatus = "connected" | "reconnecting" | "offline" | "degraded";

interface ConnectionState {
  status: ConnectionStatus;
  retryAttempt: number;
  hydrate: () => () => void;
  retryNow: () => void;
  setApiReachable: (reachable: boolean) => void;
}

let apiReachable = true;

function computeStatus(online: boolean, socketState: SocketState, retryAttempt: number): ConnectionStatus {
  if (!online || !apiReachable) return "offline";
  if (socketState === "connected") return "connected";
  if (socketState === "connecting" || socketState === "error") {
    return retryAttempt > 0 ? "reconnecting" : "degraded";
  }
  return "degraded";
}

export const useConnectionStore = create<ConnectionState>((set, get) => ({
  status: computeStatus(navigator.onLine, socketManager.connectionState, 0),
  retryAttempt: 0,

  hydrate() {
    const update = (socketState = socketManager.connectionState) => {
      set({
        status: computeStatus(navigator.onLine, socketState, get().retryAttempt),
      });
    };

    const onOnline = () => {
      set({ retryAttempt: 0 });
      update();
    };
    const onOffline = () => update();

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const unsubscribeSocket = socketManager.onConnectionState((socketState) => {
      set((state) => ({
        retryAttempt:
          socketState === "connected"
            ? 0
            : socketState === "connecting" || socketState === "error"
              ? state.retryAttempt + 1
              : state.retryAttempt,
        status: computeStatus(
          navigator.onLine,
          socketState,
          socketState === "connected"
            ? 0
            : socketState === "connecting" || socketState === "error"
              ? state.retryAttempt + 1
              : state.retryAttempt,
        ),
      }));
    });

    update();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      unsubscribeSocket();
    };
  },

  retryNow() {
    const socket = socketManager.instance;
    if (socket && !socket.connected) socket.connect();
  },

  setApiReachable(reachable) {
    apiReachable = reachable;
    set({
      status: computeStatus(navigator.onLine, socketManager.connectionState, get().retryAttempt),
    });
  },
}));
