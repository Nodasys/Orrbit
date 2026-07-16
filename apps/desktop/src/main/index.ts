import { join } from "node:path";
import { existsSync } from "node:fs";
import { app, BrowserWindow, ipcMain, nativeImage, powerMonitor, shell } from "electron";
import { registerSessionHandlers } from "./session-store.js";
import { registerMachineSettingsHandlers } from "./machine-settings.js";
import { registerInstanceConnectionHandlers } from "./instance-connection.js";
import { registerExternalLinkHandlers } from "./external-link.js";
import { registerDesktopNotificationHandlers } from "./desktop-notifications.js";
import { PRESENCE_IDLE_CHANNELS } from "./presence-idle.js";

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
  const candidates = [
    join(__dirname, "../../public/images/logo.png"),
    join(process.cwd(), "public/images/logo.png"),
    join(process.cwd(), "apps/desktop/public/images/logo.png"),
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

function bindDevToolsIcon(win: BrowserWindow, icon: Electron.NativeImage | undefined): void {
  if (!icon) return;

  const apply = () => {
    const devToolsContents = win.webContents.devToolsWebContents;
    if (!devToolsContents) return;
    const devToolsWindow = BrowserWindow.fromWebContents(devToolsContents);
    if (devToolsWindow) applyWindowIcon(devToolsWindow, icon);
  };

  win.webContents.on("devtools-opened", apply);
  if (win.webContents.isDevToolsOpened()) apply();
}

function createWindow(): void {
  const icon = resolveAppIcon();

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: "#0b0d12",
    title: "Orrbit",
    ...(icon && !icon.isEmpty() ? { icon } : {}),
    autoHideMenuBar: true,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: join(__dirname, "../preload/index.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.once("ready-to-show", () => win.show());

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
    win.webContents.openDevTools({ mode: "detach" });
    bindDevToolsIcon(win, icon);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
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
  registerMachineSettingsHandlers(ipcMain);
  registerInstanceConnectionHandlers(ipcMain);
  registerExternalLinkHandlers(ipcMain);
  registerDesktopNotificationHandlers();
  ipcMain.handle(PRESENCE_IDLE_CHANNELS.GET_SYSTEM_IDLE_TIME, () =>
    powerMonitor.getSystemIdleTime(),
  );
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
