const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000] as const;

export function computeBackoffDelayMs(attempt: number, random: () => number = Math.random): number {
  const index = Math.min(Math.max(attempt - 1, 0), BACKOFF_MS.length - 1);
  const base = BACKOFF_MS[index] ?? 30_000;
  const jitter = Math.floor(random() * 400);
  return base + jitter;
}

/** Honours "Try again in N seconds": retrying sooner only extends the server's lockout. */
export function rateLimitDelayMs(message: string | null): number | null {
  const seconds = Number(/try again in (\d+) seconds?/i.exec(message ?? "")?.[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(seconds, 600) * 1_000 + 500;
}
