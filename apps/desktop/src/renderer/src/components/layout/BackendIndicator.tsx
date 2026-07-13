import { config } from "../../lib/config.js";

export function BackendIndicator() {
  if (!import.meta.env.DEV) return null;

  const isRaspberry = config.backend === "raspberry";
  const label = isRaspberry ? "Raspberry Pi" : "Local";

  return (
    <div
      className="app-no-drag pointer-events-none fixed bottom-2 right-2 z-50 rounded-md border border-border/80 bg-bg-panel/90 px-2 py-1 text-[10px] text-content-faint shadow-sm backdrop-blur"
      title={`API: ${config.apiUrl}`}
    >
      Backend: <span className={isRaspberry ? "text-brand" : "text-content-muted"}>{label}</span>
    </div>
  );
}
