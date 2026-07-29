import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { app, BrowserWindow, ipcMain, Menu, nativeImage, powerMonitor, shell } from "electron";
import { applyAppIdentity, ORRBIT_PRODUCT_NAME } from "./app-identity.js";
import {
  disposeAppActivityHandlers,
  registerAppActivityHandlers,
  trackWindowActivity,
} from "./app-activity.js";
import { registerSessionHandlers } from "./session-store.js";
import { readMachineSettings, registerMachineSettingsHandlers } from "./machine-settings.js";
import { registerInstanceConnectionHandlers } from "./instance-connection.js";
import { registerExternalLinkHandlers } from "./external-link.js";
import { registerDesktopNotificationHandlers } from "./desktop-notifications.js";
import { registerOfflineStoreHandlers } from "./offline-store.js";
import { registerDesktopUpdateHandlers, prepareDesktopUpdatesBeforeWindow, registerDesktopUpdateLifecycle, setDesktopUpdateProgressReporter, startDesktopUpdateScheduler, markDesktopUpdateHealthy } from "./desktop-updates.js";
import { PRESENCE_IDLE_CHANNELS } from "./presence-idle.js";
import { DEEP_LINK_CHANNELS } from "../ipc-channels.js";
import {
  installDevToolsGuards,
  openDockedDevTools,
  registerDevToolsHandlers,
  shouldOpenDevToolsOnStart,
} from "./devtools.js";
import {
  dispatchDeepLink,
  consumePendingDeepLink,
  findDeepLink,
  flushPendingDeepLink,
  registerDeepLinkProtocol,
} from "./deep-links.js";
import {
  DesktopIntegration,
} from "./desktop-integration.js";
import { DESKTOP_INTEGRATION_CHANNELS } from "./desktop-integration-channels.js";
import { findDesktopLaunchAction } from "./desktop-integration-core.js";
import {
  attachRecoveryToWindow,
  prepareAppRecovery,
  registerRecoveryHandlers,
} from "./app-recovery.js";
import { diagnosticLog, registerDiagnosticsHandlers } from "./diagnostics.js";
import {
  disposeGlobalShortcut,
  getGlobalShortcutStatus,
  registerGlobalShortcut,
} from "./global-shortcut.js";
import { GLOBAL_SHORTCUT_CHANNELS } from "../ipc-channels.js";
import { registerE2eeFoundationHandlers } from "./e2ee-ipc.js";

// Before ready: AppUserModelID, product name, stable userData path.
applyAppIdentity();
registerDeepLinkProtocol();
prepareAppRecovery();

const hasSingleInstanceLock = app.requestSingleInstanceLock();
let desktopIntegration: DesktopIntegration | null = null;
let pendingDesktopAction = findDesktopLaunchAction(process.argv);
if (!hasSingleInstanceLock) {
  app.quit();
} else {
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
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const isDev = !app.isPackaged;

function resolveLogoPath(): string | undefined {
  const resourcesPath = process.resourcesPath;
  const candidates = [
    // Packaged: electron-builder extraResources
    ...(resourcesPath
      ? [join(resourcesPath, "icon.ico"), join(resourcesPath, "icon.png")]
      : []),
    join(__dirname, "../../resources/icon.ico"),
    join(__dirname, "../../resources/icon.png"),
    join(__dirname, "../../public/images/logo.png"),
    join(process.cwd(), "public/images/logo.png"),
    join(process.cwd(), "apps/desktop/public/images/logo.png"),
    join(process.cwd(), "apps/desktop/resources/icon.ico"),
    join(process.cwd(), "apps/desktop/resources/icon.png"),
  ];
  return candidates.find((path) => existsSync(path));
}

function resolveAppIcon(): Electron.NativeImage | undefined {
  const logoPath = resolveLogoPath();
  if (!logoPath) return undefined;
  const icon = nativeImage.createFromPath(logoPath);
  return icon.isEmpty() ? undefined : icon;
}

function applyWindowIcon(win: BrowserWindow, icon: Electron.NativeImage | undefined): void {
  if (!icon || win.isDestroyed()) return;
  win.setIcon(icon);
}

let mainWindow: BrowserWindow | null = null;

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
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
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
    void win.loadURL(devServerUrl);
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
  const machineSettings = await readMachineSettings();
  registerDesktopUpdateLifecycle();
  await prepareDesktopUpdatesBeforeWindow();

  // Drop Chromium's default View → Toggle Developer Tools menu entry.
  // Shortcuts are still gated by installDevToolsGuards + Developer Mode.
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        { role: "editMenu" },
        { role: "windowMenu" },
      ]),
    );
  } else {
    Menu.setApplicationMenu(null);
  }

  const icon = resolveAppIcon();
  if (icon) {
    app.on("browser-window-created", (_event, window) => {
      applyWindowIcon(window, icon);
    });
    if (process.platform === "darwin") {
      app.dock?.setIcon(icon);
    }
  }

  registerSessionHandlers(ipcMain);
  registerRecoveryHandlers(ipcMain, markDesktopUpdateHealthy);
  registerDiagnosticsHandlers(ipcMain);
  registerMachineSettingsHandlers(ipcMain);
  registerInstanceConnectionHandlers(ipcMain);
  registerExternalLinkHandlers(ipcMain);
  registerDesktopNotificationHandlers();
  registerOfflineStoreHandlers(ipcMain);
  registerDesktopUpdateHandlers(ipcMain);
  registerDevToolsHandlers(ipcMain);
  registerAppActivityHandlers();
  registerE2eeFoundationHandlers(ipcMain, () => mainWindow);
  ipcMain.handle(DEEP_LINK_CHANNELS.GET_PENDING, () => consumePendingDeepLink());
  ipcMain.handle(PRESENCE_IDLE_CHANNELS.GET_SYSTEM_IDLE_TIME, () =>
    powerMonitor.getSystemIdleTime(),
  );
  desktopIntegration = new DesktopIntegration(
    () => mainWindow ?? createWindow(icon),
    resolveLogoPath(),
    machineSettings,
  );
  ipcMain.handle(DESKTOP_INTEGRATION_CHANNELS.SET_STATE, (_event, value: unknown) =>
    desktopIntegration?.updateState(value),
  );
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
      if (
        !value ||
        typeof value.id !== "string" ||
        !value.id ||
        value.id.length > 200
      ) {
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
  disposeAppActivityHandlers();
  setDesktopUpdateProgressReporter(null);
  desktopIntegration?.destroy();
  desktopIntegration = null;
});
