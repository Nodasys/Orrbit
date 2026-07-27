export type TransferPriority = "background" | "visible" | "user" | "message";

const PRIORITY: Record<TransferPriority, number> = {
  background: 0,
  visible: 20,
  user: 40,
  message: 60,
};

interface PendingTransfer<T> {
  priority: TransferPriority;
  enqueuedAt: number;
  run: (signal: AbortSignal) => Promise<T>;
  controller: AbortController;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

const queue: Array<PendingTransfer<unknown>> = [];
let active = 0;
let concurrency = 3;

function publishActivity(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("orrbit:transfer-activity"));
  }
}

export function transferRank(priority: TransferPriority, waitedMs: number): number {
  return PRIORITY[priority] + Math.floor(waitedMs / 30_000);
}

function drain(): void {
  while (active < concurrency && queue.length > 0) {
    const now = Date.now();
    queue.sort(
      (a, b) =>
        transferRank(b.priority, now - b.enqueuedAt) -
        transferRank(a.priority, now - a.enqueuedAt),
    );
    const next = queue.shift()!;
    if (next.controller.signal.aborted) {
      next.reject(next.controller.signal.reason ?? new DOMException("Aborted", "AbortError"));
      continue;
    }
    active += 1;
    publishActivity();
    next
      .run(next.controller.signal)
      .then(next.resolve, next.reject)
      .finally(() => {
        active -= 1;
        publishActivity();
        drain();
      });
  }
}

export function setTransferConcurrency(value: number): void {
  concurrency = Math.max(1, Math.min(4, Math.floor(value)));
  drain();
}

export function scheduleTransfer<T>(
  priority: TransferPriority,
  run: (signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    queue.push({
      priority,
      enqueuedAt: Date.now(),
      run,
      controller,
      resolve: (value) => {
        signal?.removeEventListener("abort", abort);
        resolve(value as T);
      },
      reject: (error) => {
        signal?.removeEventListener("abort", abort);
        reject(error);
      },
    } as PendingTransfer<unknown>);
    drain();
  });
}

export function getTransferActivity(): { active: number; queued: number } {
  return { active, queued: queue.length };
}
