import {
  SOCKET_EVENTS,
  type FeatureFlagSnapshotDTO,
} from "@orrbit/shared";
import { api } from "./api.js";
import { config } from "./config.js";
import { socketManager } from "./socket.js";
import { isFeatureSnapshotUsable } from "./feature-flags-core.js";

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
  | "profileDiscovery"
  | "linkPreviews"
  | "largeUploads"
  | "resumableUploads"
  | "eventStreamSync"
  | "mediaProcessing"
  | "interactiveNotifications"
  | "experimentalSearch"
  | "backendCompatibility"
  | "e2eeFoundationEnabled"
  | "e2eeProtocolSpikeEnabled"
  | "e2eeDirectMessageCreationEnabled";

const DEFAULTS: Record<FeatureFlagId, boolean> = {
  voiceCalls: false,
  videoCalls: false,
  integrations: false,
  connectedApps: false,
  externalNotifications: false,
  automaticUpdates: true,
  cloudHosting: false,
  advancedExport: true,
  keyboardShortcuts: true,
  featureRequests: false,
  systemStatus: true,
  backupsUi: true,
  diagnosticsUi: true,
  usageAnalytics: false,
  profileDiscovery: false,
  linkPreviews: false,
  largeUploads: false,
  resumableUploads: false,
  eventStreamSync: false,
  mediaProcessing: false,
  interactiveNotifications: false,
  experimentalSearch: false,
  backendCompatibility: false,
  e2eeFoundationEnabled: false,
  e2eeProtocolSpikeEnabled: false,
  e2eeDirectMessageCreationEnabled: false,
};

let snapshot: FeatureFlagSnapshotDTO | null = null;
let activeAccountId: string | null = null;
const listeners = new Set<() => void>();

function cacheKey(accountId: string): string {
  return `orrbit:features:${encodeURIComponent(config.apiBase)}:${accountId}`;
}

function usable(value: FeatureFlagSnapshotDTO | null): value is FeatureFlagSnapshotDTO {
  return isFeatureSnapshotUsable(value);
}

function publish(value: FeatureFlagSnapshotDTO | null): void {
  snapshot = value;
  for (const listener of listeners) listener();
}

export async function hydrateFeatureFlags(accountId: string): Promise<void> {
  activeAccountId = accountId;
  try {
    const value = await api.getFeatureFlags();
    localStorage.setItem(cacheKey(accountId), JSON.stringify(value));
    publish(value);
  } catch {
    try {
      const cached = JSON.parse(
        localStorage.getItem(cacheKey(accountId)) ?? "null",
      ) as FeatureFlagSnapshotDTO | null;
      publish(usable(cached) ? cached : null);
    } catch {
      publish(null);
    }
  }
}

export function subscribeFeatureFlags(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetFeatureFlags(): void {
  activeAccountId = null;
  publish(null);
}

export function eraseFeatureFlagCache(accountId: string): void {
  localStorage.removeItem(cacheKey(accountId));
  if (activeAccountId === accountId) resetFeatureFlags();
}

socketManager.bindSocket("feature-flags", (socket) => {
  const refresh = () => {
    if (activeAccountId) void hydrateFeatureFlags(activeAccountId);
  };
  socket.on(SOCKET_EVENTS.FEATURE_FLAGS_CHANGED, refresh);
  return () => socket.off(SOCKET_EVENTS.FEATURE_FLAGS_CHANGED, refresh);
});

/** Optional overrides via Vite env: VITE_FF_VOICE_CALLS=1 */
function envOverride(id: FeatureFlagId): boolean | undefined {
  const key = `VITE_FF_${id.replace(/([A-Z])/g, "_$1").toUpperCase()}`;
  const raw = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.[key];
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return undefined;
}

export function isFeatureEnabled(id: FeatureFlagId): boolean {
  if (usable(snapshot) && Object.hasOwn(snapshot.flags, id)) {
    return snapshot.flags[id] ?? false;
  }
  return envOverride(id) ?? DEFAULTS[id];
}

export function hasFeatureFlagSnapshot(): boolean {
  return usable(snapshot);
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
    keyboardShortcuts: "Keyboard shortcuts are available under Help.",
    featureRequests: "Feature request submission is not available yet.",
    systemStatus: "System status is not available yet.",
    backupsUi: "Instance backups are managed during setup and updates.",
    diagnosticsUi: "Diagnostics tools are available in Advanced.",
    usageAnalytics: "Usage analytics are not collected yet.",
    profileDiscovery: "Profile discovery controls are not enforced yet.",
    linkPreviews: "Link previews are disabled by your instance administrator.",
    largeUploads: "Large uploads are disabled by your instance administrator.",
    resumableUploads: "Resumable uploads are disabled by your instance administrator.",
    eventStreamSync: "Event stream synchronization is unavailable.",
    mediaProcessing: "Media processing is disabled by your instance administrator.",
    interactiveNotifications: "Interactive notifications are unavailable.",
    experimentalSearch: "Experimental search is disabled.",
    backendCompatibility: "The backend is temporarily unavailable for normal use.",
    e2eeFoundationEnabled:
      "The internal E2EE foundation is disabled by the server.",
    e2eeProtocolSpikeEnabled:
      "Protocol experiments are isolated and never enabled in this application.",
    e2eeDirectMessageCreationEnabled:
      "End-to-end encryption is not currently available.",
  };
  return snapshot?.reasons[id] ?? reasons[id];
}
