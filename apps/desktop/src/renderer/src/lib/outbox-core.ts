import type { OfflineOutboxRecord } from "../../../preload/bridge-types.js";

const PERMANENT_STATUSES = new Set([400, 403, 404, 409, 413, 422]);

export function isPermanentOutboxError(error: unknown): boolean {
  return (
    (error !== null &&
      error !== undefined &&
      typeof error === "object" &&
      "status" in error &&
      typeof error.status === "number" &&
      PERMANENT_STATUSES.has(error.status)) ||
    (error instanceof Error && error.message.includes("MISSING_ATTACHMENT"))
  );
}

export function nextOutboxBatch(
  records: readonly OfflineOutboxRecord[],
  now = Date.now(),
  concurrency = 3,
): OfflineOutboxRecord[] {
  const targets = new Set<string>();
  const result: OfflineOutboxRecord[] = [];
  for (const record of [...records].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  )) {
    const target = `${record.kind}:${record.targetId}`;
    if (record.state === "cancelled") continue;
    if (targets.has(target)) continue;
    targets.add(target);
    if (
      record.state !== "queued" ||
      (record.nextRetryAt && Date.parse(record.nextRetryAt) > now)
    ) {
      continue;
    }
    result.push(record);
    if (result.length >= concurrency) break;
  }
  return result;
}
