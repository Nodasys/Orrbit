import type { StartupDiagnosticStage } from "../../../preload/bridge-types.js";
import { StartupTimeoutError } from "./startup-control.js";

export type StartupTransport = "http" | "socket_io" | "local_storage" | "ipc";

export interface StartupOperationEvent {
  attemptId: number;
  operationId: number;
  callSite: string;
  stage: StartupDiagnosticStage;
  transport: StartupTransport;
  destinationHostname?: string;
  endpointCategory: string;
  outcome: "started" | "succeeded" | "failed" | "timed_out" | "cancelled";
  durationMs: number;
  errorCategory?: string;
  cancellationReason?: string;
}

export interface StartupOperation {
  callSite: string;
  stage: StartupDiagnosticStage;
  transport: StartupTransport;
  destinationHostname?: string;
  endpointCategory: string;
  timeoutMs: number;
}

export class StartupCancelledError extends Error {
  constructor(readonly reason: string) {
    super(`Startup cancelled: ${reason}`);
    this.name = "StartupCancelledError";
  }
}

export class StartupAttempt {
  constructor(
    readonly id: number,
    readonly key: string,
    readonly signal: AbortSignal,
    private readonly coordinator: StartupCoordinator,
  ) {}

  isActive(): boolean {
    return this.coordinator.isActive(this.id);
  }

  operation<T>(details: StartupOperation, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    return this.coordinator.runOperation(this, details, work);
  }
}

interface ActiveStartup {
  attempt: StartupAttempt;
  controller: AbortController;
  promise: Promise<void>;
}

export class StartupCoordinator {
  private active: ActiveStartup | null = null;
  private nextAttemptId = 0;
  private nextOperationId = 0;

  constructor(private readonly onOperation?: (event: StartupOperationEvent) => void) {}

  start(
    key: string,
    work: (attempt: StartupAttempt) => Promise<void>,
    replace = false,
  ): Promise<void> {
    if (!replace && this.active?.attempt.key === key) return this.active.promise;
    this.cancel(replace ? "retry" : "replaced");

    const controller = new AbortController();
    const attempt = new StartupAttempt(++this.nextAttemptId, key, controller.signal, this);
    const promise = Promise.resolve()
      .then(() => work(attempt))
      .finally(() => {
        if (this.active?.attempt.id === attempt.id) this.active = null;
      });
    this.active = { attempt, controller, promise };
    return promise;
  }

  cancel(reason: string): void {
    this.active?.controller.abort(reason);
    this.active = null;
  }

  isActive(attemptId: number): boolean {
    return this.active?.attempt.id === attemptId && !this.active.controller.signal.aborted;
  }

  async runOperation<T>(
    attempt: StartupAttempt,
    details: StartupOperation,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (!attempt.isActive()) throw new StartupCancelledError("stale_attempt");
    const operationId = ++this.nextOperationId;
    const startedAt = Date.now();
    const controller = new AbortController();
    const cancel = () => controller.abort(String(attempt.signal.reason ?? "replaced"));
    attempt.signal.addEventListener("abort", cancel, { once: true });
    const timer = globalThis.setTimeout(() => controller.abort("timeout"), details.timeoutMs);

    const emit = (
      outcome: StartupOperationEvent["outcome"],
      extra: Pick<StartupOperationEvent, "errorCategory" | "cancellationReason"> = {},
    ) =>
      this.onOperation?.({
        attemptId: attempt.id,
        operationId,
        callSite: details.callSite,
        stage: details.stage,
        transport: details.transport,
        destinationHostname: details.destinationHostname,
        endpointCategory: details.endpointCategory,
        outcome,
        durationMs: outcome === "started" ? 0 : Date.now() - startedAt,
        ...extra,
      });

    emit("started");
    try {
      const value = await Promise.race([
        work(controller.signal),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            "abort",
            () =>
              reject(
                controller.signal.reason === "timeout"
                  ? new StartupTimeoutError(details.stage, details.timeoutMs)
                  : new StartupCancelledError(String(controller.signal.reason)),
              ),
            { once: true },
          );
        }),
      ]);
      if (!attempt.isActive()) throw new StartupCancelledError("stale_attempt");
      emit("succeeded");
      return value;
    } catch (error) {
      if (error instanceof StartupCancelledError) {
        emit("cancelled", { cancellationReason: error.reason });
      } else if (error instanceof StartupTimeoutError) {
        emit("timed_out", { errorCategory: error.code });
      } else {
        emit("failed", { errorCategory: "STARTUP_FAILED" });
      }
      throw error;
    } finally {
      globalThis.clearTimeout(timer);
      attempt.signal.removeEventListener("abort", cancel);
    }
  }
}
