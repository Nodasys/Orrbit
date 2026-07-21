/**
 * Central feature flags for incomplete or optional major features.
 * Flags gate navigation, enabled state, and explanatory copy — not permissions.
 */

export type FeatureFlagId =
  | "voiceCalls"
  | "videoCalls"
  | "integrations"
  | "connectedApps"
  | "externalNotifications"
  | "automaticUpdates"
  | "cloudHosting"
  | "advancedExport"
  | "keyboardShortcuts"
  | "featureRequests"
  | "systemStatus"
  | "backupsUi"
  | "diagnosticsUi"
  | "usageAnalytics"
  | "profileDiscovery";

const DEFAULTS: Record<FeatureFlagId, boolean> = {
  voiceCalls: false,
  videoCalls: false,
  integrations: false,
  connectedApps: false,
  externalNotifications: false,
  automaticUpdates: true,
  cloudHosting: false,
  advancedExport: true,
  keyboardShortcuts: false,
  featureRequests: false,
  systemStatus: false,
  backupsUi: false,
  diagnosticsUi: true,
  usageAnalytics: false,
  profileDiscovery: false,
};

/** Optional overrides via Vite env: VITE_FF_VOICE_CALLS=1 */
function envOverride(id: FeatureFlagId): boolean | undefined {
  const key = `VITE_FF_${id.replace(/([A-Z])/g, "_$1").toUpperCase()}`;
  const raw = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.[key];
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return undefined;
}

export function isFeatureEnabled(id: FeatureFlagId): boolean {
  return envOverride(id) ?? DEFAULTS[id];
}

export function featureReason(id: FeatureFlagId): string {
  const reasons: Record<FeatureFlagId, string> = {
    voiceCalls: "Available when voice calls are introduced.",
    videoCalls: "Available when video calling is introduced.",
    integrations: "Available when workspace integrations ship.",
    connectedApps: "Available when connected apps are introduced.",
    externalNotifications: "Available when external notification channels ship.",
    automaticUpdates: "Automatic updates are managed by your instance administrator.",
    cloudHosting: "Shown when connected to a centrally hosted Orrbit service.",
    advancedExport: "Advanced export formats are not available yet.",
    keyboardShortcuts: "A shortcuts reference will be added in a future release.",
    featureRequests: "Feature request submission is not available yet.",
    systemStatus: "System status is not available yet.",
    backupsUi: "Instance backups are managed during setup and updates.",
    diagnosticsUi: "Diagnostics tools are available in Advanced.",
    usageAnalytics: "Usage analytics are not collected yet.",
    profileDiscovery: "Profile discovery controls are not enforced yet.",
  };
  return reasons[id];
}
