export const E2EE_LOCAL_SEARCH_FOUNDATION = {
  available: false,
  scope: "device_local",
  rendererDatabaseAccess: false,
  plaintextServerIndex: false,
  encryptedAtRestRequired: true,
  rebuildable: true,
  schemaVersion: 1,
  limitation: "No local full-text engine has been selected or implemented.",
} as const;

export function e2eeLocalSearchPartition(
  accountId: string,
  deviceId: string,
): string {
  return `${accountId}:${deviceId}`;
}

export function e2eeLocalSearchMigration(
  storedVersion: number | null,
): "initialize" | "reuse" | "drop_and_rebuild" {
  if (storedVersion === null) return "initialize";
  return storedVersion === E2EE_LOCAL_SEARCH_FOUNDATION.schemaVersion
    ? "reuse"
    : "drop_and_rebuild";
}
