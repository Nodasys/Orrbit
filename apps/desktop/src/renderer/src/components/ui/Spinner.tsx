import { cn } from "../../lib/cn.js";

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-block h-5 w-5 animate-spin rounded-full border-2 border-border border-t-brand",
        className,
      )}
    />
  );
}

export function CenteredSpinner({ label }: { label?: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-content-muted">
      <Spinner />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}
