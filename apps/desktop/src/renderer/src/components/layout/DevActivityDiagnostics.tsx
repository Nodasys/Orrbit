import { useEffect, useState } from "react";
import { collectPerfDiagnostics, type PerfDiagnosticsSnapshot } from "../../lib/perf-diagnostics.js";
import { useAppActivityStore } from "../../store/app-activity.js";

/**
 * Development-only overlay. Stripped from production builds via import.meta.env.DEV.
 * Not shown to end users.
 */
export function DevActivityDiagnostics() {
  const activity = useAppActivityStore((s) => s.state);
  const [snap, setSnap] = useState<PerfDiagnosticsSnapshot | null>(null);

  useEffect(() => {
    const tick = () => setSnap(collectPerfDiagnostics());
    tick();
    const timer = window.setInterval(tick, 2000);
    return () => window.clearInterval(timer);
  }, [activity]);

  if (!snap) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed bottom-2 left-2 z-[100] max-w-[220px] rounded border border-border/60 bg-bg-panel/90 px-2 py-1 font-mono text-[9px] leading-snug text-content-faint shadow-sm"
    >
      <div>activity: {snap.activityState}</div>
      <div>rt binders: {snap.realtimeBinders}</div>
      <div>media els: {snap.mediaElements}</div>
      <div>media cache: {snap.mediaUrlCache}</div>
      <div>recent req≈ {snap.pendingFetchApprox}</div>
    </div>
  );
}
