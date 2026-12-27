export const SESSION_CHANNELS = {
  RESTORE: "session:restore",
  LOGIN: "session:login",
  LOGIN_2FA: "session:login-2fa",
  REGISTER: "session:register",
  INSTALL_ADMIN: "session:install-admin",
  REFRESH: "session:refresh",
  UPDATE_USER: "session:update-user",
  LOGOUT: "session:logout",
  CLEAR: "session:clear",
} as const;

export const MACHINE_CHANNELS = {
  GET: "machine-settings:get",
  SET: "machine-settings:set",
  RESET: "machine-settings:reset",
  CHANGED: "machine-settings:changed",
  CLEAR_CACHE: "app:clear-cache",
  METADATA: "app:metadata",
} as const;

export const INSTANCE_CONNECTION_CHANNELS = {
  GET: "instance-connection:get",
  SET: "instance-connection:set",
  SET_ACTIVE: "instance-connection:set-active",
  ADD: "instance-connection:add",
  REMOVE: "instance-connection:remove",
} as const;

export const PRESENCE_IDLE_CHANNELS = {
  GET_SYSTEM_IDLE_TIME: "presence:get-system-idle-time",
  GET_ACTIVITY: "presence:get-activity",
  CHANGED: "presence:activity-changed",
} as const;

export const DESKTOP_HEALTH_CHANNELS = {
  GET: "desktop-health:get",
  SET_CONSENT: "desktop-health:set-consent",
  SEND_PENDING: "desktop-health:send-pending",
  DISCARD_PENDING: "desktop-health:discard-pending",
  REPORT_RENDERER_ERROR: "desktop-health:report-renderer-error",
  CHANGED: "desktop-health:changed",
} as const;

export const LOCAL_CORE_CHANNELS = {
  STATUS: "local-core:status",
  OPEN: "local-core:open",
  INDEX: "local-core:index",
  REMOVE: "local-core:remove",
  SEARCH: "local-core:search",
  REFRESH: "local-core:refresh",
  CLEAR: "local-core:clear",
  FORGET: "local-core:forget",
  CACHE_GET: "local-core:cache-get",
  CACHE_PUT: "local-core:cache-put",
  CACHE_DROP: "local-core:cache-drop",
  CACHE_CLEAR: "local-core:cache-clear",
  CHANGED: "local-core:changed",
} as const;

export const EXTERNAL_LINK_CHANNELS = {
  OPEN: "orrbit:open-external-url",
} as const;

export const MEDIA_CHANNELS = {
  LIST_DISPLAY_SOURCES: "media:list-display-sources",
  SELECT_DISPLAY_SOURCE: "media:select-display-source",
  CLEAR_DISPLAY_SOURCE: "media:clear-display-source",
} as const;

export const BADGE_CHANNELS = {
  SET: "desktop:badge:set",
  NOTIFY: "desktop:notification:show",
  CLICK: "desktop:notification:click",
} as const;

export const APP_ACTIVITY_CHANNELS = {
  GET: "app-activity:get",
  CHANGED: "app-activity:changed",
  POLICY_GET: "resource-policy:get",
  POLICY_SET_NETWORK: "resource-policy:set-network",
  POLICY_CHANGED: "resource-policy:changed",
} as const;

export type AppActivityState = "active" | "unfocused" | "hidden" | "minimized" | "system-suspended";

export const DEEP_LINK_CHANNELS = {
  RECEIVED: "orrbit:deep-link-received",
  GET_PENDING: "orrbit:deep-link-get-pending",
} as const;

export const OFFLINE_CHANNELS = {
  LOAD: "offline:load",
  PUT_DRAFT: "offline:draft:put",
  DELETE_DRAFT: "offline:draft:delete",
  PUT_OUTBOX: "offline:outbox:put",
  DELETE_OUTBOX: "offline:outbox:delete",
  PUT_CACHE: "offline:cache:put",
  CLEAR_CACHE: "offline:cache:clear",
  CLEAR_ACCOUNT: "offline:account:clear",
  STAGE_FILE: "offline:file:stage",
  READ_FILE: "offline:file:read",
  DELETE_FILE: "offline:file:delete",
} as const;

export const RECOVERY_CHANNELS = {
  GET: "recovery:get",
  HEALTHY: "recovery:healthy",
  SAVE_CONTEXT: "recovery:save-context",
  REPAIR_CACHES: "recovery:repair-caches",
  RESTART_SAFE: "recovery:restart-safe",
  RESTART_SAFE_ONCE: "recovery:restart-safe-once",
  RESTART_NORMAL: "recovery:restart-normal",
  QUIT: "recovery:quit",
} as const;

export const DIAGNOSTICS_CHANNELS = {
  GET: "diagnostics:get",
  PREVIEW_REPORT: "diagnostics:report:preview",
  EXPORT_REPORT: "diagnostics:report:export",
  REPAIR: "diagnostics:repair",
  OPEN_LOGS: "diagnostics:logs:open",
  CLEAR_OLD_LOGS: "diagnostics:logs:clear-old",
  SET_VERBOSE: "diagnostics:logs:set-verbose",
  STARTUP_EVENT: "diagnostics:startup-event",
} as const;

export const GLOBAL_SHORTCUT_CHANNELS = {
  GET: "global-shortcut:get",
  CHANGED: "global-shortcut:changed",
  OPEN_PALETTE: "global-shortcut:open-palette",
} as const;

export const E2EE_CHANNELS = {
  STATUS: "e2ee-foundation:status",
  INITIALIZE_FOUNDATION: "e2ee-foundation:initialize",
} as const;

export const NOW_PLAYING_CHANNELS = {
  GET: "now-playing:get",
  CHANGED: "now-playing:changed",
  SET_PREVIEW: "now-playing:set-preview",
} as const;
