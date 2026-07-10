export interface SettingsNavItem {
  id: string;
  category: string;
  labelKey: string;
  descriptionKey?: string;
  keywords: string[];
}

export const SETTINGS_NAV: SettingsNavItem[] = [
  { id: "account.myAccount", category: "account", labelKey: "settings.nav.myAccount", keywords: ["profile", "email", "phone", "user id"] },
  { id: "account.profile", category: "account", labelKey: "settings.nav.profile", keywords: ["banner", "bio", "status", "social"] },
  { id: "account.security", category: "account", labelKey: "settings.nav.security", keywords: ["password", "sessions", "devices"] },
  { id: "account.privacy", category: "account", labelKey: "settings.nav.privacy", keywords: ["visibility", "blocked", "muted"] },
  { id: "application.appearance", category: "application", labelKey: "settings.nav.appearance", keywords: ["theme", "accent", "density"] },
  { id: "application.accessibility", category: "application", labelKey: "settings.nav.accessibility", keywords: ["contrast", "motion", "focus"] },
  { id: "application.language", category: "application", labelKey: "settings.nav.language", keywords: ["locale", "timezone", "format"] },
  { id: "application.notifications", category: "application", labelKey: "settings.nav.notifications", keywords: ["alerts", "mentions", "dnd"] },
  { id: "application.sounds", category: "application", labelKey: "settings.nav.sounds", keywords: ["volume", "audio"] },
  { id: "application.devices", category: "application", labelKey: "settings.nav.devices", keywords: ["browser", "platform", "session"] },
  { id: "application.voiceVideo", category: "application", labelKey: "settings.nav.voiceVideo", keywords: ["microphone", "camera", "speaker"] },
  { id: "application.textMedia", category: "application", labelKey: "settings.nav.textMedia", keywords: ["markdown", "preview", "emoji"] },
  { id: "application.advanced", category: "application", labelKey: "settings.nav.advanced", keywords: ["developer", "debug", "cache"] },
  { id: "workspace.workspaces", category: "workspace", labelKey: "settings.nav.workspaces", keywords: ["switch", "leave", "create"] },
  { id: "workspace.members", category: "workspace", labelKey: "settings.nav.members", keywords: ["invite", "roles", "remove"] },
  { id: "workspace.roles", category: "workspace", labelKey: "settings.nav.rolesPermissions", keywords: ["permissions", "custom role"] },
  { id: "workspace.integrations", category: "workspace", labelKey: "settings.nav.integrations", keywords: ["webhook", "oauth", "api"] },
  { id: "workspace.connectedApps", category: "workspace", labelKey: "settings.nav.connectedApps", keywords: ["third party", "revoke"] },
  { id: "data.storage", category: "data", labelKey: "settings.nav.dataStorage", keywords: ["cache", "download", "storage"] },
  { id: "data.activity", category: "data", labelKey: "settings.nav.activityHistory", keywords: ["audit", "login", "security"] },
  { id: "data.export", category: "data", labelKey: "settings.nav.exportData", keywords: ["download", "json", "backup"] },
  { id: "support.help", category: "support", labelKey: "settings.nav.helpCenter", keywords: ["support", "documentation"] },
  { id: "support.report", category: "support", labelKey: "settings.nav.reportProblem", keywords: ["bug", "issue"] },
  { id: "support.about", category: "support", labelKey: "settings.nav.about", keywords: ["version", "license", "build"] },
];

export const SETTINGS_CATEGORIES = [
  { id: "account", labelKey: "settings.categories.account" },
  { id: "application", labelKey: "settings.categories.application" },
  { id: "workspace", labelKey: "settings.categories.workspace" },
  { id: "data", labelKey: "settings.categories.data" },
  { id: "support", labelKey: "settings.categories.support" },
] as const;

export function findSettingsNavItem(id: string): SettingsNavItem | undefined {
  return SETTINGS_NAV.find((item) => item.id === id);
}

export function filterSettingsNav(query: string): SettingsNavItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return SETTINGS_NAV;
  return SETTINGS_NAV.filter(
    (item) =>
      item.id.includes(normalized) ||
      item.keywords.some((keyword) => keyword.includes(normalized)),
  );
}
