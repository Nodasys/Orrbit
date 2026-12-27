import { isWebClient } from "../lib/config.js";
import type { FeatureFlagId } from "../lib/feature-flags.js";
import { isFeatureEnabled } from "../lib/feature-flags.js";

export interface SettingsNavItem {
  id: string;
  category: string;
  labelKey: string;
  descriptionKey?: string;
  keywords: string[];
  /** Hide from nav unless feature flag is on (page may still exist as unavailable). */
  featureFlag?: FeatureFlagId;
  /** Show as disabled “coming later” entry when flag is off. */
  showWhenDisabled?: boolean;
  /** About this computer's app (updates, tray, local data): hidden in the web client. */
  desktopOnly?: boolean;
}

export const SETTINGS_NAV: SettingsNavItem[] = [
  // ACCOUNT
  {
    id: "account.myAccount",
    category: "account",
    labelKey: "settings.nav.myAccount",
    keywords: ["profile", "email", "phone", "user id", "account"],
  },
  {
    id: "account.profile",
    category: "account",
    labelKey: "settings.nav.profile",
    keywords: ["banner", "bio", "avatar", "display name"],
  },
  {
    id: "account.security",
    category: "account",
    labelKey: "settings.nav.security",
    keywords: ["password", "sessions", "devices", "2fa", "two factor"],
  },
  {
    id: "account.privacy",
    category: "account",
    labelKey: "settings.nav.privacy",
    keywords: ["visibility", "dm", "read receipts", "typing"],
  },
  {
    id: "account.connections",
    category: "account",
    labelKey: "settings.nav.connections",
    keywords: [
      "discord",
      "github",
      "steam",
      "spotify",
      "deezer",
      "music",
      "listening",
      "linked accounts",
    ],
  },

  // APPLICATION
  {
    id: "application.appearance",
    category: "application",
    labelKey: "settings.nav.appearance",
    keywords: ["theme", "accent", "density", "zoom", "font"],
  },
  {
    id: "application.accessibility",
    category: "application",
    labelKey: "settings.nav.accessibility",
    keywords: ["contrast", "motion", "focus", "dyslexia", "color blind"],
  },
  {
    id: "application.language",
    category: "application",
    labelKey: "settings.nav.language",
    keywords: ["locale", "timezone", "format", "region", "spellcheck"],
  },
  {
    id: "application.notifications",
    category: "application",
    labelKey: "settings.nav.notifications",
    keywords: ["alerts", "mentions", "dnd", "desktop", "badge"],
  },
  {
    id: "application.windows",
    desktopOnly: true,
    category: "application",
    labelKey: "settings.nav.windowsBackground",
    keywords: ["windows", "tray", "taskbar", "startup", "background", "close"],
  },
  {
    id: "application.sounds",
    category: "application",
    labelKey: "settings.nav.sounds",
    keywords: ["volume", "audio", "mute", "preset"],
  },
  {
    id: "application.voiceVideo",
    category: "application",
    labelKey: "settings.nav.voiceVideo",
    keywords: ["microphone", "camera", "speaker", "calls"],
    featureFlag: "voiceCalls",
    showWhenDisabled: true,
  },
  {
    id: "application.textMedia",
    category: "application",
    labelKey: "settings.nav.textMedia",
    keywords: ["markdown", "preview", "emoji", "gif", "data saver", "messages", "media"],
  },
  {
    id: "application.performance",
    desktopOnly: true,
    category: "application",
    labelKey: "desktopSystems.performance.title",
    keywords: ["battery", "network", "data usage", "downloads", "performance", "power"],
  },
  {
    id: "application.advanced",
    category: "application",
    labelKey: "settings.nav.advanced",
    keywords: ["developer", "debug", "cache", "hardware"],
  },

  // WORKSPACES
  {
    id: "workspace.workspaces",
    category: "workspaces",
    labelKey: "settings.nav.workspaces",
    keywords: ["switch", "leave", "create", "workspace"],
  },
  {
    id: "workspace.integrations",
    category: "workspaces",
    labelKey: "settings.nav.integrations",
    keywords: ["slack", "webhook", "bot"],
    featureFlag: "integrations",
    showWhenDisabled: true,
  },

  // DATA
  {
    id: "data.storage",
    desktopOnly: true,
    category: "data",
    labelKey: "settings.nav.dataStorage",
    keywords: ["cache", "download", "storage"],
  },
  {
    id: "data.backups",
    category: "data",
    labelKey: "settings.nav.backups",
    keywords: ["backup", "restore"],
    featureFlag: "backupsUi",
    showWhenDisabled: true,
  },
  {
    id: "data.activity",
    category: "data",
    labelKey: "settings.nav.activityHistory",
    keywords: ["audit", "login", "security", "history"],
  },
  {
    id: "data.localSearch",
    desktopOnly: true,
    category: "data",
    labelKey: "settings.nav.localSearch",
    keywords: ["search", "index", "offline", "rust", "recherche", "hors ligne"],
  },
  {
    id: "data.crashReports",
    desktopOnly: true,
    category: "data",
    labelKey: "settings.nav.crashReports",
    keywords: ["crash", "report", "telemetry", "bug", "privacy", "plantage"],
  },
  {
    id: "data.export",
    category: "data",
    labelKey: "settings.nav.exportData",
    keywords: ["download", "json", "gdpr", "export"],
  },

  // APPLICATION MANAGEMENT
  {
    id: "management.members",
    category: "management",
    labelKey: "settings.nav.membersRoles",
    keywords: ["members", "roles", "permissions", "users", "admin", "instance", "disable"],
  },
  {
    id: "management.updates",
    desktopOnly: true,
    category: "management",
    labelKey: "settings.nav.updates",
    keywords: ["update", "version", "release", "upgrade"],
  },
  {
    id: "management.feedback",
    category: "management",
    labelKey: "settings.nav.feedbackInbox",
    keywords: ["feedback", "reports", "ideas", "bugs", "inbox", "suggestions"],
  },
  {
    id: "management.desktopHealth",
    desktopOnly: true,
    category: "management",
    labelKey: "settings.nav.desktopHealth",
    keywords: ["crash", "rollout", "release", "health", "versions", "plantage"],
  },
  {
    id: "management.diagnostics",
    desktopOnly: true,
    category: "management",
    labelKey: "settings.nav.diagnostics",
    keywords: ["logs", "connection", "debug", "diagnose"],
  },
  {
    id: "management.about",
    category: "management",
    labelKey: "settings.nav.about",
    keywords: ["version", "license", "build", "orrbit"],
  },

  // HELP
  {
    id: "help.center",
    category: "help",
    labelKey: "settings.nav.helpCenter",
    keywords: ["support", "documentation", "docs"],
  },
  {
    id: "help.shortcuts",
    category: "help",
    labelKey: "settings.nav.keyboardShortcuts",
    keywords: ["hotkeys", "shortcuts", "command palette", "bindings"],
  },
  {
    id: "help.report",
    category: "help",
    labelKey: "settings.nav.reportProblem",
    keywords: ["bug", "issue", "report"],
  },
  {
    id: "help.featureRequests",
    category: "help",
    labelKey: "settings.nav.featureRequests",
    keywords: ["idea", "request", "feedback", "vote", "suggestion"],
  },
  {
    id: "help.status",
    category: "help",
    labelKey: "settings.nav.systemStatus",
    keywords: ["uptime", "status", "outage"],
    featureFlag: "systemStatus",
  },

  // LEGAL
  {
    id: "legal.privacy",
    category: "legal",
    labelKey: "settings.nav.privacyPolicy",
    keywords: ["gdpr", "privacy policy", "data"],
  },
  {
    id: "legal.terms",
    category: "legal",
    labelKey: "settings.nav.termsOfService",
    keywords: ["tos", "terms", "conditions"],
  },
  {
    id: "legal.licenses",
    category: "legal",
    labelKey: "settings.nav.openSourceLicenses",
    keywords: ["oss", "license", "dependencies", "npm"],
  },
  {
    id: "legal.notices",
    category: "legal",
    labelKey: "settings.nav.thirdPartyNotices",
    keywords: ["fonts", "assets", "notices"],
  },
  {
    id: "legal.information",
    category: "legal",
    labelKey: "settings.nav.legalInformation",
    keywords: ["publisher", "copyright", "hosting", "jurisdiction"],
  },
];

export const SETTINGS_CATEGORIES = [
  { id: "account", labelKey: "settings.categories.account" },
  { id: "application", labelKey: "settings.categories.application" },
  { id: "workspaces", labelKey: "settings.categories.workspaces" },
  { id: "data", labelKey: "settings.categories.data" },
  { id: "management", labelKey: "settings.categories.management" },
  { id: "help", labelKey: "settings.categories.help" },
  { id: "legal", labelKey: "settings.categories.legal" },
] as const;

/** Legacy section ids → canonical (preserve deep links / stored UI state). */
export const SETTINGS_SECTION_ALIASES: Record<string, string> = {
  "application.updates": "management.updates",
  "application.devices": "account.security",
  "support.help": "help.center",
  "support.report": "help.report",
  "support.about": "management.about",
};

export function resolveSettingsSectionId(id: string): string {
  return SETTINGS_SECTION_ALIASES[id] ?? id;
}

export function findSettingsNavItem(id: string): SettingsNavItem | undefined {
  const resolved = resolveSettingsSectionId(id);
  return SETTINGS_NAV.find((item) => item.id === resolved);
}

export function isNavItemVisible(item: SettingsNavItem): boolean {
  if (item.desktopOnly && isWebClient) return false;
  if (!item.featureFlag) return true;
  if (isFeatureEnabled(item.featureFlag)) return true;
  return Boolean(item.showWhenDisabled);
}

export function isNavItemInteractive(item: SettingsNavItem): boolean {
  if (!item.featureFlag) return true;
  return isFeatureEnabled(item.featureFlag);
}

function foldSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Filter the nav by id, keyword and — when a translator is given — the label the user actually
 * reads, so searching "thème" or "confidentialité" works in French too.
 */
export function filterSettingsNav(
  query: string,
  translate?: (labelKey: string) => string,
): SettingsNavItem[] {
  const visible = SETTINGS_NAV.filter(isNavItemVisible);
  const normalized = foldSearchText(query.trim());
  if (!normalized) return visible;
  return visible.filter((item) => {
    const label = foldSearchText(translate ? translate(item.labelKey) : item.labelKey);
    return (
      item.id.toLowerCase().includes(normalized) ||
      label.includes(normalized) ||
      item.keywords.some((keyword) => keyword.includes(normalized) || normalized.includes(keyword))
    );
  });
}

/** Ensure each major feature has a single canonical nav id (for tests). */
export function assertNoDuplicateCanonicalRoutes(): string[] {
  const seen = new Map<string, string>();
  const errors: string[] = [];
  for (const [legacy, canonical] of Object.entries(SETTINGS_SECTION_ALIASES)) {
    if (SETTINGS_NAV.some((item) => item.id === legacy)) {
      errors.push(`Legacy id ${legacy} still in SETTINGS_NAV; use ${canonical}`);
    }
    seen.set(legacy, canonical);
  }
  const ids = SETTINGS_NAV.map((i) => i.id);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  for (const id of dupes) errors.push(`Duplicate nav id: ${id}`);
  return errors;
}
