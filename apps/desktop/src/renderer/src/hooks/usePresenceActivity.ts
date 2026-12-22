import { useEffect } from "react";
import { type ActivityLevel, setActivityLevel } from "../lib/activity-level.js";
import { socketManager } from "../lib/socket.js";
import { useAuthStore } from "../store/auth.js";

const IDLE_THRESHOLD_SECONDS = 300;
const FALLBACK_POLL_MS = 15_000;

/**
 * Tells the server whether the person is at their computer. The desktop app
 * decides from input anywhere on the system (and locking the screen), so using
 * another app never counts as being away.
 */
export function usePresenceActivity(): void {
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    if (status !== "authenticated") return;
    const presence = window.orrbit.presence;
    let level: ActivityLevel = "active";
    let sent: ActivityLevel | null = null;
    let disposed = false;

    const send = (force = false) => {
      if (socketManager.connectionState !== "connected") return;
      if (!force && sent === level) return;
      sent = level;
      socketManager.updateActivityState(level);
    };
    const apply = (next: ActivityLevel) => {
      level = next;
      setActivityLevel(next);
      send();
    };

    // The handshake already carries the level; say it once more once the server
    // has finished setting the connection up, in case it changed meanwhile.
    let resendTimer: number | undefined;
    const stopConnected = socketManager.onTransportConnected(() => {
      sent = level;
      window.clearTimeout(resendTimer);
      resendTimer = window.setTimeout(() => send(true), 1_500);
    });

    let stopWatching: () => void;
    if (presence.subscribeActivity && presence.getActivity) {
      stopWatching = presence.subscribeActivity(apply);
      void presence.getActivity().then((current) => {
        if (!disposed) apply(current);
      });
    } else {
      const check = async () => {
        const idleSeconds = await presence.getSystemIdleTime().catch(() => 0);
        if (!disposed) apply(idleSeconds >= IDLE_THRESHOLD_SECONDS ? "idle" : "active");
      };
      void check();
      const timer = window.setInterval(() => void check(), FALLBACK_POLL_MS);
      stopWatching = () => window.clearInterval(timer);
    }

    return () => {
      disposed = true;
      window.clearTimeout(resendTimer);
      stopWatching();
      stopConnected();
    };
  }, [status]);
}
