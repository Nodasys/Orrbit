import type { StartupDiagnosticStage } from "../../../preload/bridge-types.js";

export type StartupStage = StartupDiagnosticStage | "failed";

export class StartupTimeoutError extends Error {
  readonly code = "STARTUP_STAGE_TIMEOUT";

  constructor(
    readonly stage: StartupDiagnosticStage,
    readonly timeoutMs: number,
  ) {
    super(`${stage} timed out after ${timeoutMs}ms`);
    this.name = "StartupTimeoutError";
  }
}

export function withStartupTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  stage: StartupDiagnosticStage,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(
      () => reject(new StartupTimeoutError(stage, timeoutMs)),
      timeoutMs,
    );
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        globalThis.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function startupErrorCategory(error: unknown): string {
  if (error instanceof StartupTimeoutError) return error.code;
  if (error instanceof DOMException && error.name === "AbortError") return "STARTUP_ABORTED";
  if (error instanceof TypeError) return "STARTUP_NETWORK_ERROR";
  return "STARTUP_FAILED";
}
