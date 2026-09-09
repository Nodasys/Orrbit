import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

/**
 * Central trusted-renderer gate for privileged IPC.
 * contextIsolation alone is not enough — every privileged handler must call this.
 */
export function isTrustedRendererEvent(
  event: IpcMainInvokeEvent,
  getWindow: () => BrowserWindow | null,
): boolean {
  const win = getWindow();
  if (!win || win.isDestroyed()) return false;
  if (event.sender !== win.webContents) return false;
  if (event.senderFrame !== win.webContents.mainFrame) return false;

  try {
    const senderUrl = event.senderFrame.url;
    const expectedUrl = win.webContents.getURL();
    const sender = new URL(senderUrl);
    const expected = new URL(expectedUrl);
    if (sender.protocol !== expected.protocol) return false;
    if (sender.protocol === "file:") return sender.href === expected.href;
    return ["http:", "https:"].includes(sender.protocol) && sender.origin === expected.origin;
  } catch {
    return false;
  }
}

export function requireTrustedRenderer(
  event: IpcMainInvokeEvent,
  getWindow: () => BrowserWindow | null,
): void {
  if (!isTrustedRendererEvent(event, getWindow)) {
    throw new Error("Unauthorized");
  }
}

/** Wrap an ipcMain.handle callback so untrusted senders never reach the body. */
export function trustedIpcHandler<Args extends unknown[], Result>(
  getWindow: () => BrowserWindow | null,
  handler: (event: IpcMainInvokeEvent, ...args: Args) => Result,
): (event: IpcMainInvokeEvent, ...args: Args) => Result {
  return (event, ...args) => {
    requireTrustedRenderer(event, getWindow);
    return handler(event, ...args);
  };
}

/** Pure helper for unit tests (mirrors e2ee-ipc-core checks). */
export function isTrustedRendererContext(input: {
  senderWindowId: number | null;
  expectedWindowId: number | null;
  senderUrl: string;
  expectedUrl: string;
  isMainFrame: boolean;
}): boolean {
  if (
    input.senderWindowId == null ||
    input.senderWindowId !== input.expectedWindowId ||
    !input.isMainFrame
  ) {
    return false;
  }
  try {
    const sender = new URL(input.senderUrl);
    const expected = new URL(input.expectedUrl);
    if (sender.protocol !== expected.protocol) return false;
    if (sender.protocol === "file:") return sender.href === expected.href;
    return ["http:", "https:"].includes(sender.protocol) && sender.origin === expected.origin;
  } catch {
    return false;
  }
}
