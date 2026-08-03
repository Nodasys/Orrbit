/**
 * Lightweight settings registry — ownership, scope, and persistence provider.
 * Values still flow through existing machine/API stores; this documents canonical keys.
 */

import type { FeatureFlagId } from "../lib/feature-flags.js";

export type SettingScope = "device" | "user" | "instance" | "workspace" | "conversation";
export type PersistenceProvider =
  | "machine-settings"
  | "user-preferences"
  | "notification-preferences"
  | "media-data-saver"
  | "none";

export interface SettingDefinition {
  key: string;
  category: string;
  /** Canonical settings section id */
  section: string;
  scope: SettingScope;
  provider: PersistenceProvider;
  featureFlag?: FeatureFlagId;
  /** Another section that must not also own this control */
  aliases?: string[];
}

/** Canonical ownership — one section per major feature. */
export const CANONICAL = {
  updates: "management.updates",
  backups: "data.backups",
  diagnostics: "management.diagnostics",
  notifications: "application.notifications",
  sounds: "application.sounds",
  privacy: "account.privacy",
  appearance: "application.appearance",
  about: "management.about",
  legal: "legal.information",
} as const;

export const SETTINGS_REGISTRY: SettingDefinition[] = [
  {
    key: "appearance",
    category: "application",
    section: CANONICAL.appearance,
    scope: "device",
    provider: "machine-settings",
  },
  {
    key: "accentColor",
    category: "application",
    section: CANONICAL.appearance,
    scope: "device",
    provider: "machine-settings",
  },
  {
    key: "notifications.*",
    category: "application",
    section: CANONICAL.notifications,
    scope: "user",
    provider: "notification-preferences",
  },
  {
    key: "masterSoundEnabled",
    category: "application",
    section: CANONICAL.sounds,
    scope: "device",
    provider: "machine-settings",
  },
  {
    key: "notificationVolume",
    category: "application",
    section: CANONICAL.sounds,
    scope: "device",
    provider: "machine-settings",
  },
  {
    key: "privacy.*",
    category: "account",
    section: CANONICAL.privacy,
    scope: "user",
    provider: "user-preferences",
  },
  {
    key: "dataSaver",
    category: "application",
    section: "application.textMedia",
    scope: "user",
    provider: "media-data-saver",
    aliases: ["data.storage"],
  },
  {
    key: "updates",
    category: "management",
    section: CANONICAL.updates,
    scope: "instance",
    provider: "none",
    aliases: ["application.advanced", "management.about"],
  },
  {
    key: "hardwareAcceleration",
    category: "application",
    section: "application.advanced",
    scope: "device",
    provider: "machine-settings",
  },
  {
    key: "voiceDevices",
    category: "application",
    section: "application.voiceVideo",
    scope: "device",
    provider: "machine-settings",
    featureFlag: "voiceCalls",
  },
];

export const SETTINGS_SCHEMA_VERSION = 2;

/** Migration notes when reorganizing nav / keys (preserve user values). */
export const SETTINGS_MIGRATIONS: Array<{ version: number; note: string }> = [
  {
    version: 2,
    note: "Nav reorganized: Updates/About → Application management; Devices merged into Security; storage.dataSaver deprecated in favor of /media/data-saver.",
  },
];
