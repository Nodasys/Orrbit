import { type BrowserWindow, session } from "electron";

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

export function registerMediaSecurity(getWindow: () => BrowserWindow | null): void {
  const appSession = session.defaultSession;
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
  appSession.setDisplayMediaRequestHandler((_request, callback) => callback({}), {
    useSystemPicker: true,
  });
}
