import { useEffect, useRef } from "react";
import type { ActivityState } from "@orrbit/shared";
import { allowsNonessentialPolling } from "../lib/app-activity.js";
import { socketManager } from "../lib/socket.js";
import { useAppActivityStore } from "../store/app-activity.js";
import { useAuthStore } from "../store/auth.js";

const IDLE_THRESHOLD_SECONDS = 300;
const POLL_INTERVAL_MS = 30_000;
const LOCAL_ACTIVITY_THROTTLE_MS = 5_000;

export function usePresenceActivity(): void {
  const status = useAuthStore((s) => s.status);
  const activityStateRef = useRef<ActivityState>("active");
  const lastLocalActivityRef = useRef(Date.now());
  const lastEmitRef = useRef(0);

  useEffect(() => {
    if (status !== "authenticated") return;

    const markLocalActivity = () => {
      lastLocalActivityRef.current = Date.now();
    };

    const emitActivity = (next: "active" | "idle") => {
      if (activityStateRef.current === next) return;
      activityStateRef.current = next;
      socketManager.updateActivityState(next);
    };

    const evaluate = async () => {
      if (socketManager.connectionState !== "connected") return;
      // Skip idle IPC while occluded — presence socket stays up for messaging.
      if (!allowsNonessentialPolling(useAppActivityStore.getState().state)) return;

      let systemIdleSeconds = 0;
      try {
        systemIdleSeconds = await window.orrbit.presence.getSystemIdleTime();
      } catch {
        systemIdleSeconds = 0;
      }

      const localIdleSeconds = (Date.now() - lastLocalActivityRef.current) / 1000;
      const isIdle =
        systemIdleSeconds >= IDLE_THRESHOLD_SECONDS ||
        localIdleSeconds >= IDLE_THRESHOLD_SECONDS;

      emitActivity(isIdle ? "idle" : "active");
    };

    const onLocalActivity = () => {
      const now = Date.now();
      if (now - lastEmitRef.current < LOCAL_ACTIVITY_THROTTLE_MS) {
        markLocalActivity();
        return;
      }
      lastEmitRef.current = now;
      markLocalActivity();
      if (activityStateRef.current === "idle") {
        emitActivity("active");
      }
    };

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "wheel",
      "focus",
    ];
    for (const event of events) {
      window.addEventListener(event, onLocalActivity, { passive: true });
    }

    void evaluate();
    const timer = window.setInterval(() => void evaluate(), POLL_INTERVAL_MS);

    return () => {
      for (const event of events) {
        window.removeEventListener(event, onLocalActivity);
      }
      window.clearInterval(timer);
    };
  }, [status]);
}
