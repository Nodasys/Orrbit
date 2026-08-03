import { type BrowserWindow, desktopCapturer, type IpcMain, session } from "electron";
import { MEDIA_CHANNELS } from "../ipc-channels.js";

function trustedRenderer(
  webContentsId: number,
  requestingUrl: string,
  getWindow: () => BrowserWindow | null,
) {
  const win = getWindow();
  if (!win || win.isDestroyed() || win.webContents.id !== webContentsId) return false;
  try {
    const expected = new URL(win.webContents.getURL());
    const requested = new URL(requestingUrl);
    return expected.protocol === requested.protocol && expected.origin === requested.origin;
  } catch {
    return false;
  }
}

const displaySourceOptions = {
  types: ["screen", "window"] as Array<"screen" | "window">,
  thumbnailSize: { width: 320, height: 180 },
  fetchWindowIcons: true,
};

export function registerMediaSecurity(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  const appSession = session.defaultSession;
  let pendingDisplaySource: { id: string; shareAudio: boolean; expiresAt: number } | null = null;

  const trustedIpcSender = (event: Electron.IpcMainInvokeEvent) => {
    const win = getWindow();
    return Boolean(
      win &&
        !win.isDestroyed() &&
        event.sender === win.webContents &&
        event.senderFrame === win.webContents.mainFrame &&
        trustedRenderer(event.sender.id, event.senderFrame.url, getWindow),
    );
  };

  ipcMain.handle(MEDIA_CHANNELS.LIST_DISPLAY_SOURCES, async (event) => {
    if (!trustedIpcSender(event)) throw new Error("Display capture is unavailable");
    return (await desktopCapturer.getSources(displaySourceOptions)).map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.id.startsWith("screen:") ? ("screen" as const) : ("window" as const),
      thumbnail: source.thumbnail.toDataURL(),
      appIcon: source.appIcon?.toDataURL() ?? null,
    }));
  });

  ipcMain.handle(MEDIA_CHANNELS.SELECT_DISPLAY_SOURCE, async (event, value: unknown) => {
    const selection = value as { id?: unknown; shareAudio?: unknown };
    if (
      !trustedIpcSender(event) ||
      !selection ||
      typeof selection.id !== "string" ||
      selection.id.length > 512 ||
      typeof selection.shareAudio !== "boolean"
    ) {
      throw new Error("Display source selection is invalid");
    }
    const source = (await desktopCapturer.getSources(displaySourceOptions)).find(
      (candidate) => candidate.id === selection.id,
    );
    if (!source) throw new Error("The selected display source is no longer available");
    pendingDisplaySource = {
      id: source.id,
      shareAudio: selection.shareAudio && process.platform === "win32",
      expiresAt: Date.now() + 30_000,
    };
    return { ok: true } as const;
  });

  appSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission !== "media") return false;
    return Boolean(webContents && trustedRenderer(webContents.id, requestingOrigin, getWindow));
  });
  appSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const mediaDetails = details as Electron.MediaAccessPermissionRequest;
    const allowed =
      permission === "media" &&
      trustedRenderer(webContents.id, details.requestingUrl, getWindow) &&
      (mediaDetails.mediaTypes ?? []).every((type) => type === "audio" || type === "video");
    callback(allowed);
  });
  appSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const win = getWindow();
    const selection = pendingDisplaySource;
    pendingDisplaySource = null;
    if (
      !win ||
      win.isDestroyed() ||
      request.frame !== win.webContents.mainFrame ||
      !trustedRenderer(win.webContents.id, request.frame.url, getWindow) ||
      !request.videoRequested ||
      !selection ||
      selection.expiresAt < Date.now()
    ) {
      callback({});
      return;
    }
    const source = (await desktopCapturer.getSources(displaySourceOptions)).find(
      (candidate) => candidate.id === selection.id,
    );
    if (!source) {
      callback({});
      return;
    }
    callback({
      video: source,
      audio: request.audioRequested && selection.shareAudio ? "loopback" : undefined,
    });
  });
}
