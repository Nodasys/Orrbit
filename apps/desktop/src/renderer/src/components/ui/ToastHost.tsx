import { useToastStore } from "../../store/toast.js";
import { cn } from "../../lib/cn.js";

export function ToastHost() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-full max-w-sm flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            "pointer-events-auto rounded-md border px-3 py-2 text-sm shadow-lg",
            toast.tone === "error" && "border-danger/40 bg-[#241419] text-red-100",
            toast.tone === "success" && "border-brand/40 bg-bg-panel text-content",
            toast.tone === "info" && "border-border bg-bg-panel text-content",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <p>{toast.message}</p>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="shrink-0 text-xs text-content-faint hover:text-content"
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
