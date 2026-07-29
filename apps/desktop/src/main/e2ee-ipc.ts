import {
  BrowserWindow,
  type IpcMain,
  type IpcMainInvokeEvent,
} from "electron";
import { E2EE_CHANNELS } from "../ipc-channels.js";
import {
  getE2eeFoundationStorageStatus,
  initializeE2eeFoundationState,
} from "./e2ee-state-store.js";
import { isTrustedE2eeIpcContext } from "./e2ee-ipc-core.js";
import { diagnosticLog } from "./diagnostics.js";

function assertTrustedSender(
  event: IpcMainInvokeEvent,
  expectedWindow: BrowserWindow | null,
): void {
  const senderWindow = BrowserWindow.fromWebContents(event.sender);
  const senderFrame = event.senderFrame;
  if (
    !expectedWindow ||
    !senderFrame ||
    expectedWindow.isDestroyed() ||
    !isTrustedE2eeIpcContext({
      senderWindowId: senderWindow?.id ?? null,
      expectedWindowId: expectedWindow.id,
      senderUrl: senderFrame.url,
      expectedUrl: expectedWindow.webContents.getURL(),
      isMainFrame: senderFrame === event.sender.mainFrame,
    })
  ) {
    throw new Error("Untrusted E2EE IPC sender");
  }
}

function validateFoundationIdentity(value: unknown): asserts value is {
  accountId: string;
  deviceId: string;
  deviceDirectoryVersion: string;
} {
  const item = value as Record<string, unknown> | null;
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (
    !item ||
    typeof item.accountId !== "string" ||
    !uuid.test(item.accountId) ||
    typeof item.deviceId !== "string" ||
    !uuid.test(item.deviceId) ||
    typeof item.deviceDirectoryVersion !== "string" ||
    !/^(0|[1-9][0-9]{0,19})$/.test(item.deviceDirectoryVersion) ||
    Object.keys(item).some(
      (key) =>
        !["accountId", "deviceId", "deviceDirectoryVersion"].includes(key),
    )
  ) {
    throw new Error("Invalid E2EE foundation payload");
  }
}

export function registerE2eeFoundationHandlers(
  ipcMain: IpcMain,
  getMainWindow: () => BrowserWindow | null,
): void {
  ipcMain.removeHandler(E2EE_CHANNELS.STATUS);
  ipcMain.removeHandler(E2EE_CHANNELS.INITIALIZE_FOUNDATION);
  ipcMain.handle(E2EE_CHANNELS.STATUS, async (event) => {
    assertTrustedSender(event, getMainWindow());
    return {
      ...(await getE2eeFoundationStorageStatus()),
      protocol: "unavailable" as const,
      productionReady: false as const,
    };
  });
  ipcMain.handle(
    E2EE_CHANNELS.INITIALIZE_FOUNDATION,
    async (event, value: unknown) => {
      assertTrustedSender(event, getMainWindow());
      validateFoundationIdentity(value);
      try {
        await initializeE2eeFoundationState(value);
      } catch (error) {
        diagnosticLog("warn", "e2ee-foundation-initialization-failed", {
          code:
            error instanceof Error &&
            /^(E2EE_[A-Z_]+)$/.test(error.message)
              ? error.message
              : "E2EE_FOUNDATION_INITIALIZATION_FAILED",
        });
        throw error;
      }
      return { ok: true as const };
    },
  );
}
