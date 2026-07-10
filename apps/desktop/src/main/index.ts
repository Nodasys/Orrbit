import { join } from "node:path";
import { existsSync } from "node:fs";
import { app, BrowserWindow, ipcMain, nativeImage, powerMonitor, shell } from "electron";
import { registerSessionHandlers } from "./session-store.js";
import { registerMachineSettingsHandlers } from "./machine-settings.js";
import { registerExternalLinkHandlers } from "./external-link.js";
import { PRESENCE_IDLE_CHANNELS } from "./presence-idle.js";

const isDev = !app.isPackaged;

function resolveLogoPath(): string | undefined {
  const candidates = [
    join(__dirname, "../../public/images/logo.png"),
    join(process.cwd(), "public/images/logo.png"),
    join(process.cwd(), "apps/desktop/public/images/logo.png"),
  ];
  return candidates.find((path) => existsSync(path));
}

function createWindow(): void {
  const logoPath = resolveLogoPath();
  const icon = logoPath ? nativeImage.createFromPath(logoPath) : undefined;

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

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  const devServerUrl = process.env["ELECTRON_RENDERER_URL"];
  if (isDev && devServerUrl) {
    void win.loadURL(devServerUrl);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  registerSessionHandlers(ipcMain);
  registerMachineSettingsHandlers(ipcMain);
  registerExternalLinkHandlers(ipcMain);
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
