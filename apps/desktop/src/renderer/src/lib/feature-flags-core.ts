import type { FeatureFlagSnapshotDTO } from "@orrbit/shared";

const MAX_OFFLINE_SNAPSHOT_AGE_MS = 7 * 86_400_000;

export function isFeatureSnapshotUsable(
  value: FeatureFlagSnapshotDTO | null,
  now = Date.now(),
): value is FeatureFlagSnapshotDTO {
  return Boolean(
    value &&
      Number.isFinite(Date.parse(value.issuedAt)) &&
      Date.parse(value.issuedAt) > now - MAX_OFFLINE_SNAPSHOT_AGE_MS &&
      Number.isFinite(Date.parse(value.expiresAt)) &&
      Date.parse(value.expiresAt) > now,
  );
}
