import { useEffect, useState } from "react";

export function SafeModeBanner() {
  const [safeMode, setSafeMode] = useState(false);
  useEffect(() => {
    void window.orrbit.recovery.get().then((status) => setSafeMode(status.safeMode));
  }, []);
  if (!safeMode) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-[10000] flex items-center justify-center gap-3 bg-amber-500 px-3 py-2 text-sm font-medium text-black">
      Safe mode is active. Hardware acceleration and extensions are disabled.
      <button
        type="button"
        className="rounded border border-black/40 px-2 py-0.5 hover:bg-black/10"
        onClick={() => void window.orrbit.recovery.restartNormal()}
      >
        Restart normally
      </button>
    </div>
  );
}
