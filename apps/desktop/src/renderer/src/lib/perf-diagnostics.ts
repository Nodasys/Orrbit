import { getRegisteredMediaElementCount } from "../components/media/media-playback.js";
import { getAuthenticatedMediaUrlCacheSize } from "../components/media/useAuthenticatedMediaUrl.js";
import { getAppActivityState } from "../store/app-activity.js";
import { socketManager } from "./socket.js";

export interface PerfDiagnosticsSnapshot {
  activityState: string;
  realtimeBinders: number;
  mediaElements: number;
  mediaUrlCache: number;
  pendingFetchApprox: number;
}

/** Best-effort pending request count via PerformanceResourceTiming (dev only). */
function countRecentPendingishRequests(): number {
  if (typeof performance === "undefined" || !performance.getEntriesByType) return 0;
  const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const cutoff = performance.now() - 5_000;
  return entries.filter((entry) => entry.startTime >= cutoff && entry.responseEnd === 0).length;
}

export function collectPerfDiagnostics(): PerfDiagnosticsSnapshot {
  return {
    activityState: getAppActivityState(),
    realtimeBinders: socketManager.getRealtimeBinderCount(),
    mediaElements: getRegisteredMediaElementCount(),
    mediaUrlCache: getAuthenticatedMediaUrlCacheSize(),
    pendingFetchApprox: countRecentPendingishRequests(),
  };
}
