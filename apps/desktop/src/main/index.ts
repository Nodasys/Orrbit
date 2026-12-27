import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, ipcMain, Menu, shell } from "electron";
import { DEEP_LINK_CHANNELS, GLOBAL_SHORTCUT_CHANNELS } from "../ipc-channels.js";
import {
  disposeAppActivityHandlers,
  registerAppActivityHandlers,
  trackWindowActivity,
} from "./app-activity.js";
import {
  applyAppIdentity,
  applyTaskbarIdentity,
  ORRBIT_PRODUCT_NAME,
  repairWindowsNotificationIdentity,
} from "./app-identity.js";
import {
  attachRecoveryToWindow,
  prepareAppRecovery,
  registerRecoveryHandlers,
} from "./app-recovery.js";
import { loadWindowIcon, resolveShellIconPath, resolveTrayIconPath } from "./branding-icon.js";
import { applyInstanceCsp, installRendererCsp } from "./csp-session.js";
import {
  consumePendingDeepLink,
  dispatchDeepLink,
  findDeepLink,
  flushPendingDeepLink,
  registerDeepLinkProtocol,
} from "./deep-links.js";
import {
  disposeDesktopHealth,
  prepareDesktopHealth,
  registerDesktopHealth,
  reportHealthyStart,
} from "./desktop-health.js";
import { DesktopIntegration } from "./desktop-integration.js";
import { DESKTOP_INTEGRATION_CHANNELS } from "./desktop-integration-channels.js";
import { findDesktopLaunchAction } from "./desktop-integration-core.js";
import { registerDesktopNotificationHandlers } from "./desktop-notifications.js";
import {
  getDesktopHealthEndpoint,
  getDesktopUpdateStatus,
  markDesktopUpdateHealthy,
  prepareDesktopUpdatesBeforeWindow,
  registerDesktopUpdateHandlers,
  registerDesktopUpdateLifecycle,
  setDesktopUpdateProgressReporter,
  startDesktopUpdateScheduler,
} from "./desktop-updates.js";
import {
  installDevToolsGuards,
  openDockedDevTools,
  registerDevToolsHandlers,
  shouldOpenDevToolsOnStart,
} from "./devtools.js";
import { diagnosticLog, registerDiagnosticsHandlers } from "./diagnostics.js";
import { registerE2eeFoundationHandlers } from "./e2ee-ipc.js";
import { registerExternalLinkHandlers } from "./external-link.js";
import {
  disposeGlobalShortcut,
  getGlobalShortcutStatus,
  registerGlobalShortcut,
} from "./global-shortcut.js";
import {
  readInstanceConnectionSettings,
  registerInstanceConnectionHandlers,
} from "./instance-connection.js";
import { disposeLocalCore, registerLocalCore } from "./local-core.js";
import { readMachineSettings, registerMachineSettingsHandlers } from "./machine-settings.js";
import { registerMediaSecurity } from "./media-security.js";
import { pinActiveInstanceToReachableIpv4, rendererDevUrl } from "./network-address.js";
import { disposeNowPlaying, registerNowPlaying } from "./now-playing.js";
import { registerOfflineStoreHandlers } from "./offline-store.js";
import { disposePresenceIdle, registerPresenceIdle } from "./presence-idle.js";
import { registerSessionHandlers } from "./session-store.js";
import { isSafeExternalUrl } from "./url-safety.js";

// Before ready: AppUserModelID, product name, stable userData path.
applyAppIdentity();
registerDeepLinkProtocol();
prepareDesktopHealth();
prepareAppRecovery();

// WGC StartCapture returns E_INVALIDARG (-2147024809) on some Windows setups;
// DXGI Desktop Duplication is the reliable full-screen fallback.
if (process.platform === "win32") {
  app.commandLine.appendSwitch(
    "disable-features",
    "WebRtcAllowWgcScreenCapturer,WebRtcAllowWgcDesktopCapturer",
  );
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
let desktopIntegration: DesktopIntegration | null = null;
let pendingDesktopAction = findDesktopLaunchAction(process.argv);
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  // Before ready: a dead IPv6 address must not win over a working IPv4 one.
  pinActiveInstanceToReachableIpv4();
  app.on("second-instance", (_event, argv) => {
    const payload = findDeepLink(argv);
    if (payload) dispatchDeepLink(payload);
    const action = findDesktopLaunchAction(argv);
    if (desktopIntegration) desktopIntegration.handleLaunchAction(action);
    else pendingDesktopAction = action;
    if (!payload && !action) {
      const win = BrowserWindow.getAllWindows()[0];
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    }
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    const payload = findDeepLink([url]);
    if (payload) dispatchDeepLink(payload);
  });
  const initialDeepLink = findDeepLink(process.argv);
  if (initialDeepLink) dispatchDeepLink(initialDeepLink);
}

/** Must run before app.ready — Chromium ignores later changes. */
function applyHardwareAccelerationFromDisk(): void {
  try {
    const path = join(app.getPath("userData"), "machine-settings.json");
    if (!existsSync(path)) return;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { hardwareAcceleration?: boolean };
    if (parsed.hardwareAcceleration === false) {
      app.disableHardwareAcceleration();
    }
  } catch {
    /* keep default acceleration */
  }
}
applyHardwareAccelerationFromDisk();

function isSafeNavigationUrl(url: string): boolean {
  return isSafeExternalUrl(url);
}

const isDev = !app.isPackaged;

function applyWindowIcon(win: BrowserWindow, icon: Electron.NativeImage | undefined): void {
  if (!icon || win.isDestroyed()) return;
  win.setIcon(icon);
}

let mainWindow: BrowserWindow | null = null;

/** Must match the renderer tab strip height (h-9). */
const TITLE_BAR_HEIGHT = 36;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function createWindow(icon: Electron.NativeImage | undefined): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: "#0b0d12",
    title: ORRBIT_PRODUCT_NAME,
    ...(icon && !icon.isEmpty() ? { icon } : {}),
    autoHideMenuBar: true,
    // The tab strip is the title bar: macOS keeps its inset traffic lights, Windows/Linux draw
    // native caption buttons over the strip's right edge (the renderer reserves that space).
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    ...(process.platform === "darwin"
      ? {}
      : {
          titleBarOverlay: { color: "#0f1218", symbolColor: "#9aa4b2", height: TITLE_BAR_HEIGHT },
        }),
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow = win;
  attachRecoveryToWindow(win);
  desktopIntegration?.attachWindow(win);

  win.once("ready-to-show", () => {
    applyWindowIcon(win, icon);
    if (!process.argv.includes("--hidden")) win.show();
  });
  win.webContents.once("did-finish-load", () => {
    flushPendingDeepLink(win);
    if (pendingDesktopAction) {
      desktopIntegration?.handleLaunchAction(pendingDesktopAction);
      pendingDesktopAction = null;
    }
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });
  trackWindowActivity(win);

  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.alt || input.shift) return;
    if (!(input.control || input.meta) || input.key.toLowerCase() !== "w") return;
    // Chromium treats Ctrl/Cmd+W as close-window when there is no menu. The signed-in
    // shell installs __orrbitCloseTab; otherwise keep the shortcut as close-window.
    event.preventDefault();
    void win.webContents
      .executeJavaScript(
        "typeof window.__orrbitCloseTab==='function'&&window.__orrbitCloseTab()",
        true,
      )
      .then((handled) => {
        if (!handled && !win.isDestroyed()) win.close();
      })
      .catch(() => {
        if (!win.isDestroyed()) win.close();
      });
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (url !== win.webContents.getURL()) {
      event.preventDefault();
      if (isSafeNavigationUrl(url)) void shell.openExternal(url);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeNavigationUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  const devServerUrl = process.env["ELECTRON_RENDERER_URL"];
  if (isDev && devServerUrl) {
    void win.loadURL(rendererDevUrl(devServerUrl));
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  // Never open DevTools by default. Opt-in via ORRBIT_OPEN_DEVTOOLS_ON_START=true
  // AND Developer Mode (persisted machine setting).
  if (shouldOpenDevToolsOnStart()) {
    void readMachineSettings().then((settings) => {
      if (settings.developerMode && !win.isDestroyed()) {
        void openDockedDevTools(win);
      }
    });
  }
  return win;
}

app.whenReady().then(async () => {
  installDevToolsGuards();
  installRendererCsp(isDev);
  try {
    const settings = await readInstanceConnectionSettings();
    const active = settings.instances.find((item) => item.id === settings.activeInstanceId);
    applyInstanceCsp(active?.apiBaseUrl ?? null);
  } catch {
    applyInstanceCsp(null);
  }
  const machineSettings = await readMachineSettings();

  // Before the first window, which may be the update progress one.
  const shellIconPath = resolveShellIconPath();
  repairWindowsNotificationIdentity(shellIconPath);
  const icon = loadWindowIcon();
  app.on("browser-window-created", (_event, window) => {
    applyWindowIcon(window, icon);
    applyTaskbarIdentity(window, shellIconPath);
  });

  registerDesktopUpdateLifecycle();
  await prepareDesktopUpdatesBeforeWindow();

  // Drop Chromium's default View → Toggle Developer Tools menu entry.
  // Shortcuts are still gated by installDevToolsGuards + Developer Mode.
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]),
    );
  } else {
    Menu.setApplicationMenu(null);
  }

  if (icon) {
    if (process.platform === "darwin") {
      app.dock?.setIcon(icon);
    }
  }

  const getMainWindow = () => mainWindow;
  registerSessionHandlers(ipcMain, getMainWindow);
  registerRecoveryHandlers(
    ipcMain,
    async () => {
      await markDesktopUpdateHealthy();
      void reportHealthyStart();
    },
    getMainWindow,
  );
  registerDiagnosticsHandlers(ipcMain, getMainWindow);
  registerMachineSettingsHandlers(ipcMain, getMainWindow);
  registerMediaSecurity(ipcMain, getMainWindow);
  registerInstanceConnectionHandlers(ipcMain, getMainWindow);
  registerExternalLinkHandlers(ipcMain, getMainWindow);
  registerDesktopNotificationHandlers();
  registerOfflineStoreHandlers(ipcMain, getMainWindow);
  registerDesktopUpdateHandlers(ipcMain, getMainWindow);
  registerDevToolsHandlers(ipcMain);
  registerAppActivityHandlers();
  registerE2eeFoundationHandlers(ipcMain, () => mainWindow);
  ipcMain.handle(DEEP_LINK_CHANNELS.GET_PENDING, () => consumePendingDeepLink());
  registerPresenceIdle(ipcMain);
  registerDesktopHealth(ipcMain, {
    getWindow: getMainWindow,
    channel: () => getDesktopUpdateStatus().channel,
    baseUrl: getDesktopHealthEndpoint(),
  });
  desktopIntegration = new DesktopIntegration(
    () => mainWindow ?? createWindow(icon),
    resolveTrayIconPath(),
    machineSettings,
  );
  ipcMain.handle(DESKTOP_INTEGRATION_CHANNELS.SET_STATE, (_event, value: unknown) =>
    desktopIntegration?.updateState(value),
  );
  ipcMain.handle(DESKTOP_INTEGRATION_CHANNELS.TITLE_BAR, (_event, value: unknown) => {
    const colors = value as { color?: unknown; symbolColor?: unknown } | null;
    const color = typeof colors?.color === "string" ? colors.color : "";
    const symbolColor = typeof colors?.symbolColor === "string" ? colors.symbolColor : "";
    if (!HEX_COLOR.test(color) || !HEX_COLOR.test(symbolColor)) throw new Error("Invalid colors");
    if (process.platform === "darwin" || !mainWindow || mainWindow.isDestroyed())
      return { ok: false };
    mainWindow.setTitleBarOverlay({ color, symbolColor, height: TITLE_BAR_HEIGHT });
    return { ok: true };
  });
  ipcMain.handle(DESKTOP_INTEGRATION_CHANNELS.ATTENTION, (_event, value: unknown) => {
    desktopIntegration?.requestAttention(value);
    return { ok: true };
  });
  ipcMain.handle(
    DESKTOP_INTEGRATION_CHANNELS.PROGRESS,
    (
      _event,
      value: {
        id?: unknown;
        progress?: {
          transferred?: unknown;
          total?: unknown;
          state?: unknown;
        } | null;
      },
    ) => {
      if (!value || typeof value.id !== "string" || !value.id || value.id.length > 200) {
        throw new Error("Invalid progress id");
      }
      if (value.progress === null) {
        desktopIntegration?.setProgress(`transfer:${value.id}`, null);
        return { ok: true };
      }
      const progress = value.progress;
      if (
        !progress ||
        typeof progress.transferred !== "number" ||
        !Number.isFinite(progress.transferred) ||
        typeof progress.total !== "number" ||
        !Number.isFinite(progress.total) ||
        progress.total <= 0 ||
        !["normal", "paused", "error"].includes(String(progress.state))
      ) {
        throw new Error("Invalid transfer progress");
      }
      desktopIntegration?.setProgress(`transfer:${value.id}`, {
        transferred: Math.max(0, progress.transferred),
        total: progress.total,
        state: progress.state as "normal" | "paused" | "error",
      });
      return { ok: true };
    },
  );
  desktopIntegration.initialize();
  ipcMain.handle(GLOBAL_SHORTCUT_CHANNELS.GET, () => getGlobalShortcutStatus());
  registerGlobalShortcut(machineSettings, () => mainWindow ?? createWindow(icon));
  registerNowPlaying(ipcMain, machineSettings, () => mainWindow);
  registerLocalCore(ipcMain, {
    getWindow: () => mainWindow,
    enabled: machineSettings.localSearchEnabled !== false,
  });
  diagnosticLog("info", "desktop-ready", {
    hardwareAcceleration: machineSettings.hardwareAcceleration,
  });
  setDesktopUpdateProgressReporter((progress) =>
    desktopIntegration?.setProgress("desktop-update", progress),
  );
  startDesktopUpdateScheduler();

  app.on("activate", () => {
    desktopIntegration?.showWindow();
  });
});

app.on("before-quit", () => {
  diagnosticLog("info", "desktop-before-quit");
  desktopIntegration?.markQuitting();
});

app.on("will-quit", () => {
  disposeGlobalShortcut();
  disposeNowPlaying();
  disposePresenceIdle();
  disposeDesktopHealth();
  disposeLocalCore();
  disposeAppActivityHandlers();
  setDesktopUpdateProgressReporter(null);
  desktopIntegration?.destroy();
  desktopIntegration = null;
});
