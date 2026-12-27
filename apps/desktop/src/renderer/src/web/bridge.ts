import type { UserDTO } from "@orrbit/shared";
import {
  DEFAULT_MACHINE_SETTINGS,
  sanitizeMachineSettings,
} from "../../../main/machine-settings-core.js";
import type {
  DeepLinkCommand,
  DiagnosticsSnapshot,
  InstanceConnectionSettings,
  MachineSettings,
  OfflineAttachmentPlaceholder,
  RecoveryStatus,
  ResourcePolicy,
} from "../../../preload/bridge-types.js";
import { config } from "../lib/config.js";

type OrrbitBridgeApi = Window["orrbit"];
type OrrbitSession = NonNullable<Awaited<ReturnType<OrrbitBridgeApi["session"]["refresh"]>>>;
type OrrbitAuthResult = Awaited<ReturnType<OrrbitBridgeApi["session"]["login"]>>;
type AppActivityState = Awaited<ReturnType<NonNullable<OrrbitBridgeApi["activity"]>["get"]>>;

/**
 * The web client's stand-in for the desktop bridge (preload). Same interface,
 * browser means: the session lives in an HttpOnly cookie the page cannot read,
 * settings in localStorage, notifications through the Notification API.
 * Desktop-only features (updates, tray, media controls, local core) are absent,
 * and the screens that use them already hide themselves when they are.
 */

const SETTINGS_KEY = "orrbit:web:machine-settings";
const IDLE_AFTER_MS = 5 * 60_000;

function emitter<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value: T) {
      for (const listener of listeners) listener(value);
    },
    subscribe(listener: (value: T) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/* ── Session ─────────────────────────────────────────────────────────────── */

class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = `HTTP_${status}`;
  }
}

function clientHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-orrbit-client": "web",
    "x-client-platform": "web",
    "x-client-version": config.clientVersion,
    "x-client-channel": config.clientChannel,
    "x-api-contract-version": String(config.apiContractVersion),
    "x-local-data-schema-version": String(config.localDataSchemaVersion),
    "x-client-capabilities": config.clientCapabilities.join(","),
  };
}

async function request<T>(
  path: string,
  options: { body?: unknown; method?: string; token?: string } = {},
): Promise<T> {
  const headers = clientHeaders();
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const response = await fetch(`${config.apiBase}${path}`, {
    method: options.method ?? "POST",
    headers,
    credentials: "same-origin",
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const parsed = (await response.json()) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      // Keep the status-only message.
    }
    throw new HttpError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

interface WebTokens {
  accessToken: string;
  sessionId: string;
}

let currentUser: UserDTO | null = null;
let refreshInFlight: Promise<OrrbitSession | null> | null = null;

async function rotate(): Promise<WebTokens | null> {
  try {
    const result = await request<{ tokens: WebTokens }>("/auth/refresh", { body: {} });
    return result.tokens;
  } catch (error) {
    if (error instanceof HttpError && [400, 401, 403].includes(error.status)) return null;
    throw error;
  }
}

function refresh(): Promise<OrrbitSession | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const tokens = await rotate();
    if (!tokens) {
      currentUser = null;
      return null;
    }
    if (!currentUser) {
      const me = await request<{ user: UserDTO }>("/auth/me", {
        method: "GET",
        token: tokens.accessToken,
      });
      currentUser = me.user;
    }
    return { user: currentUser, accessToken: tokens.accessToken, sessionId: tokens.sessionId };
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function authenticate(path: string, input: unknown): Promise<OrrbitAuthResult> {
  const result = await request<
    Omit<OrrbitAuthResult, "accessToken" | "sessionId"> & { tokens?: WebTokens }
  >(path, { body: input });
  const { tokens, ...rest } = result;
  if (!tokens) return rest as OrrbitAuthResult;
  currentUser = result.user;
  return { user: result.user, accessToken: tokens.accessToken, sessionId: tokens.sessionId };
}

async function endSession(): Promise<void> {
  currentUser = null;
  try {
    await request("/auth/logout", { body: {} });
  } catch {
    // Signing out locally must work while the server is unreachable.
  }
}

/* ── Machine settings (this browser) ─────────────────────────────────────── */

const settingsChanged = emitter<MachineSettings>();

function readSettings(): MachineSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return sanitizeMachineSettings(JSON.parse(raw));
  } catch {
    // Unreadable: start from the defaults.
  }
  const language = navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
  return sanitizeMachineSettings({ ...DEFAULT_MACHINE_SETTINGS, language });
}

function writeSettings(next: MachineSettings): MachineSettings {
  const clean = sanitizeMachineSettings(next);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
  } catch {
    // Private browsing or full storage: keep it for this visit.
  }
  settingsChanged.emit(clean);
  return clean;
}

/* ── Activity (visibility, focus, idle) ──────────────────────────────────── */

let lastInputAt = Date.now();
const activityChanged = emitter<AppActivityState>();
const idleChanged = emitter<"active" | "idle">();
let idleLevel: "active" | "idle" = "active";

function activity(): AppActivityState {
  if (document.visibilityState === "hidden") return "hidden";
  return document.hasFocus() ? "active" : "unfocused";
}

function trackActivity(): void {
  const input = () => {
    lastInputAt = Date.now();
    if (idleLevel === "idle") {
      idleLevel = "active";
      idleChanged.emit(idleLevel);
    }
  };
  for (const name of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) {
    window.addEventListener(name, input, { passive: true, capture: true });
  }
  const changed = () => activityChanged.emit(activity());
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  window.setInterval(() => {
    if (idleLevel === "active" && Date.now() - lastInputAt >= IDLE_AFTER_MS) {
      idleLevel = "idle";
      idleChanged.emit(idleLevel);
    }
  }, 15_000);
}

function resourcePolicy(): ResourcePolicy {
  const state = activity();
  return {
    activity: state,
    onBattery: false,
    energySaver: false,
    screenLocked: false,
    limitedNetwork: false,
    offline: !navigator.onLine,
    safeMode: false,
    allowAnimations: true,
    allowMediaPreload: state !== "hidden",
    allowAutomaticDownloads: true,
    allowBackgroundPreviews: state !== "hidden",
    allowUpdateDownload: false,
    essentialMessaging: true,
    reasonCodes: [],
  };
}

/* ── Notifications ───────────────────────────────────────────────────────── */

const notificationClicks = emitter<{ notificationId: string; command: DeepLinkCommand }>();
const baseTitle = document.title || "Orrbit";

function showNotification(payload: {
  title: string;
  body: string;
  notificationId: string;
  command: DeepLinkCommand;
  silent?: boolean;
}): { ok: boolean; reason?: string } {
  if (typeof Notification === "undefined") return { ok: false, reason: "unsupported" };
  if (Notification.permission === "default") {
    // Asked once; the browser only shows the prompt after a click on the page.
    void Notification.requestPermission().catch(() => undefined);
    return { ok: false, reason: "permission" };
  }
  if (Notification.permission !== "granted") return { ok: false, reason: "permission" };
  const notification = new Notification(payload.title, {
    body: payload.body,
    tag: payload.notificationId,
    silent: payload.silent,
    icon: "./images/logo.png",
  });
  notification.onclick = () => {
    window.focus();
    notification.close();
    notificationClicks.emit({ notificationId: payload.notificationId, command: payload.command });
  };
  return { ok: true };
}

/* ── Files staged while offline (kept for this visit only) ───────────────── */

const stagedFiles = new Map<string, { file: File; createdAt: string }>();

/* ── The bridge ──────────────────────────────────────────────────────────── */

function instanceSettings(): InstanceConnectionSettings {
  const origin = window.location.origin;
  return {
    schemaVersion: 2,
    activeInstanceId: "web",
    instances: [
      {
        id: "web",
        baseUrl: origin,
        apiBaseUrl: `${origin}/api`,
        instanceName: null,
        isLocal: false,
        origin: "default",
        lastConnectedAt: new Date().toISOString(),
      },
    ],
  };
}

function recoveryStatus(): RecoveryStatus {
  return {
    version: 1,
    cleanExit: true,
    exitReason: "running",
    startupFailures: 0,
    lastStartedAt: new Date().toISOString(),
    lastHealthyAt: null,
    lastKnownGoodVersion: config.clientVersion,
    safeMode: false,
    safeModePersistent: false,
    rendererRecoveries: 0,
    lastContext: { activeView: null, route: null, selection: null },
    windowBounds: null,
    windowMaximized: false,
    events: [],
    currentVersion: config.clientVersion,
  };
}

function diagnostics(): DiagnosticsSnapshot {
  const settings = readSettings();
  return {
    generatedAt: new Date().toISOString(),
    application: {
      version: config.clientVersion,
      channel: "stable",
      electronVersion: "",
      operatingSystem: navigator.userAgent.slice(0, 120),
      uptimeSeconds: Math.round(performance.now() / 1000),
      backgroundMode: activity(),
      safeMode: false,
      hardwareAcceleration: true,
      packaged: true,
      lastHealthyAt: null,
      lastRecoveryAt: null,
    },
    storage: {
      runtimeCacheBytes: null,
      offlineStateBytes: null,
      mediaCacheBytes: null,
      updateBytes: null,
      logBytes: null,
      availableDiskBytes: null,
      localDatabase: "unavailable",
      searchIndex: "unavailable",
    },
    background: {
      notificationsAvailable: typeof Notification !== "undefined",
      notificationPaused: settings.notificationPauseUntil !== null,
      privacy: settings.notificationPrivacy,
      trayEnabled: false,
      startupWithWindows: false,
      backgroundAllowed: false,
      doNotDisturb: null,
    },
    logging: { verboseUntil: null, retentionDays: 0, maximumFileBytes: 0 },
    e2eeFoundation: {
      securityClaim: "End-to-end encryption is not currently available",
      protocol: "unavailable",
      storage: "unavailable",
      localSearch: "unavailable",
      productionReady: false,
      protocolSpikePackaged: false,
    },
  };
}

function openExternal(url: string): Promise<{ ok: boolean }> {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return Promise.resolve({ ok: false });
    window.open(parsed.toString(), "_blank", "noopener,noreferrer");
    return Promise.resolve({ ok: true });
  } catch {
    return Promise.resolve({ ok: false });
  }
}

const ok = <T extends object = { ok: true }>(value?: T) =>
  Promise.resolve((value ?? { ok: true }) as T);
const nothing = () => Promise.resolve();
const noSubscription = () => () => undefined;
const unavailable = () => Promise.resolve({ ok: false, reason: "unavailable" });

export function createWebBridge(): OrrbitBridgeApi {
  trackActivity();
  return {
    platform: "web" as NodeJS.Platform,
    openExternalUrl: openExternal,
    session: {
      restore: () => refresh().catch(() => null),
      login: (input) => authenticate("/auth/login", input),
      login2fa: (input) => authenticate("/auth/login/2fa", input),
      register: (input) => authenticate("/auth/register", input),
      installAdministrator: () => Promise.reject(new Error("Install Orrbit from the desktop app.")),
      refresh,
      updateUser: (user) => {
        currentUser = user;
        return nothing();
      },
      logout: endSession,
      clear: endSession,
    },
    recovery: {
      get: () => Promise.resolve(recoveryStatus()),
      markHealthy: () => Promise.resolve(recoveryStatus()),
      saveContext: () => Promise.resolve(recoveryStatus()),
      repairCaches: () => ok(),
      restartSafe: async () => window.location.reload(),
      restartSafeOnce: async () => window.location.reload(),
      restartNormal: async () => window.location.reload(),
      quit: nothing,
    },
    settings: {
      get: () => Promise.resolve(readSettings()),
      set: (patch) => Promise.resolve(writeSettings({ ...readSettings(), ...patch })),
      reset: () => Promise.resolve(writeSettings(DEFAULT_MACHINE_SETTINGS)),
      subscribe: (listener) => settingsChanged.subscribe(listener),
    },
    media: {
      // The browser shows its own screen picker when sharing starts.
      listDisplaySources: () => Promise.resolve([]),
      selectDisplaySource: () => ok({ ok: true as const, generation: 0 }),
      clearDisplaySource: () => ok(),
    },
    offline: {
      load: () => Promise.resolve({ drafts: [], outbox: [], cache: [], attachments: [] }),
      putDraft: nothing,
      deleteDraft: nothing,
      putOutbox: nothing,
      deleteOutbox: nothing,
      putCache: nothing,
      clearCache: nothing,
      clearAccount: async () => stagedFiles.clear(),
      stageFile: async (_accountId, file): Promise<OfflineAttachmentPlaceholder> => {
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();
        stagedFiles.set(id, { file, createdAt });
        return { id, name: file.name, size: file.size, type: file.type, missing: false, createdAt };
      },
      readFile: async (_accountId, id) => {
        const staged = stagedFiles.get(id);
        if (!staged) throw new Error("This file is no longer available");
        return {
          id,
          name: staged.file.name,
          size: staged.file.size,
          type: staged.file.type,
          data: new Uint8Array(await staged.file.arrayBuffer()),
        };
      },
      deleteFile: async (_accountId, id) => {
        stagedFiles.delete(id);
      },
    },
    desktop: {
      setState: (state) => Promise.resolve(state),
      requestAttention: () => ok({ ok: true }),
      setTitleBarColors: () => ok({ ok: true }),
      setTransferProgress: () => ok({ ok: true }),
      onAction: noSubscription,
    },
    instance: {
      getConnection: () => Promise.resolve(instanceSettings()),
      setConnection: () => Promise.resolve(instanceSettings()),
      setActive: () => Promise.resolve(instanceSettings()),
      add: () => Promise.resolve(instanceSettings()),
      remove: () => Promise.resolve(instanceSettings()),
    },
    app: {
      metadata: () =>
        Promise.resolve({
          name: "Orrbit",
          version: config.clientVersion,
          electronVersion: "",
          platform: "web" as NodeJS.Platform,
          isPackaged: true,
        }),
      clearCache: nothing,
    },
    diagnostics: {
      get: () => Promise.resolve(diagnostics()),
      previewReport: (renderer) =>
        Promise.resolve({
          reportId: crypto.randomUUID(),
          generatedAt: new Date().toISOString(),
          summary: "Web client",
          diagnostics: diagnostics(),
          renderer: (renderer ?? {}) as never,
          recentLogs: [],
        }),
      exportReport: () => ok({ ok: false, canceled: true }),
      repair: () => ok(),
      openLogs: unavailable,
      clearOldLogs: () => ok(),
      setVerbose: () => Promise.resolve({ verboseUntil: null }),
      logStartup: nothing,
    },
    e2eeFoundation: {
      status: () =>
        Promise.resolve({
          storage: "unavailable",
          accountCount: 0,
          deviceCount: 0,
          pendingEnvelopeCount: 0,
          protocol: "unavailable",
          productionReady: false,
        }),
      initialize: () => ok(),
    },
    globalShortcut: {
      get: () =>
        Promise.resolve({
          enabled: false,
          accelerator: "",
          registered: false,
          reason: "unavailable",
        }),
      subscribe: noSubscription,
      onOpenPalette: noSubscription,
    },
    developer: {
      openDevTools: unavailable,
      closeDevTools: () => ok({ ok: false }),
      toggleDevTools: unavailable,
      isDevToolsOpen: () => Promise.resolve({ open: false }),
      reload: async () => {
        window.location.reload();
        return { ok: true };
      },
      openLogsFolder: unavailable,
    },
    presence: {
      getSystemIdleTime: () => Promise.resolve(Math.floor((Date.now() - lastInputAt) / 1000)),
      getActivity: () => Promise.resolve(idleLevel),
      subscribeActivity: (listener) => idleChanged.subscribe(listener),
    },
    activity: {
      get: () => Promise.resolve(activity()),
      subscribe: (listener) => activityChanged.subscribe(listener),
      getPolicy: () => Promise.resolve(resourcePolicy()),
      setNetwork: () => ok(),
      subscribePolicy: (listener) => activityChanged.subscribe(() => listener(resourcePolicy())),
    },
    shell: { openExternalUrl: openExternal },
    deepLinks: {
      getPending: () => Promise.resolve(null),
      subscribe: noSubscription,
    },
    notifications: {
      setBadge: ({ hasUnread, importantCount }) => {
        document.title =
          importantCount > 0
            ? `(${importantCount}) ${baseTitle}`
            : hasUnread
              ? `• ${baseTitle}`
              : baseTitle;
        return ok({ ok: true });
      },
      showDesktop: (payload) => Promise.resolve(showNotification(payload)),
      onClick: (listener) => notificationClicks.subscribe(listener),
      isWindowFocused: () => document.hasFocus(),
    },
  };
}
