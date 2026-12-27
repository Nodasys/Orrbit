/**
 * Interface errors become crash reports kept on this computer. They leave it only if the
 * person agreed (Settings → Crash reports); the main process applies that choice.
 */

const IGNORED = [/ResizeObserver loop/i, /^Script error\.?$/i];

export function reportRendererError(error: unknown, componentStack?: string | null): void {
  const bridge = window.orrbit?.crashReports;
  if (!bridge) return;
  const value = error instanceof Error ? error : new Error(String(error));
  const message = `${value.name}: ${value.message}`;
  if (IGNORED.some((pattern) => pattern.test(value.message))) return;
  const stack = [value.stack, componentStack ? `Component stack:${componentStack}` : null]
    .filter(Boolean)
    .join("\n");
  void bridge.reportRendererError({ message, stack: stack || undefined }).catch(() => undefined);
}

let installed = false;

export function installRendererErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("error", (event) => {
    // Failed images and scripts also fire "error", without an Error object.
    if (!(event.error instanceof Error)) return;
    reportRendererError(event.error);
  });
}
