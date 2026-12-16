import { readFile } from "node:fs/promises";
import type { StatusIpv6DTO } from "@orrbit/shared";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The check runs every minute; a few missed runs mean it stopped. */
const STALE_MS = 5 * 60 * 1000;

/**
 * Reads the log of deploy/vps/ipv6-keepalive: one "<unix seconds> <result>" line per run, where
 * the result is 1 (ok), 2 (ok after a retry) or 0 (no answer).
 */
export function summarizeIpv6Log(log: string, now: number): StatusIpv6DTO | null {
  const checks = log.split("\n").flatMap((line) => {
    const match = /^(\d{10}) ([012])$/.exec(line.trim());
    return match ? [{ at: Number(match[1]) * 1000, result: match[2] }] : [];
  });
  const last = checks.at(-1);
  if (!last) return null;

  const recent = checks.filter((check) => check.at > now - DAY_MS);
  const failed = recent.filter((check) => check.result === "0").length;
  const lastFailure = checks.filter((check) => check.result === "0").at(-1);
  return {
    status:
      now - last.at > STALE_MS ? "unknown" : last.result === "0" ? "unavailable" : "operational",
    checkedAt: new Date(last.at).toISOString(),
    // Rounded down: one failure in a day must not read as 100 %.
    availabilityPercent: recent.length
      ? Math.floor(((recent.length - failed) / recent.length) * 1000) / 10
      : null,
    recoveries: recent.filter((check) => check.result === "2").length,
    lastFailureAt: lastFailure ? new Date(lastFailure.at).toISOString() : null,
  };
}

export async function readIpv6Status(path: string | undefined): Promise<StatusIpv6DTO | null> {
  if (!path) return null;
  try {
    return summarizeIpv6Log(await readFile(path, "utf8"), Date.now());
  } catch {
    return null;
  }
}
