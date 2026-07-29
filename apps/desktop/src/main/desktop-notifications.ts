import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  Notification,
  ipcMain,
  nativeImage,
  type NativeImage,
} from "electron";
import { BADGE_CHANNELS } from "../ipc-channels.js";
import { ORRBIT_PRODUCT_NAME } from "./app-identity.js";
import {
  validateDeepLinkCommand,
  type DeepLinkCommand,
} from "./deep-link-url.js";
import { rememberStableNotification } from "./desktop-notification-core.js";
import { isScreenLocked } from "./app-activity.js";

const overlayCache = new Map<string, NativeImage>();
const shownNotifications = new Set<string>();

function resolveNotificationIcon(): NativeImage | undefined {
  const resourcesPath = process.resourcesPath;
  const candidates = [
    ...(resourcesPath
      ? [join(resourcesPath, "icon.png"), join(resourcesPath, "icon.ico")]
      : []),
    join(__dirname, "../../resources/icon.png"),
    join(__dirname, "../../resources/icon.ico"),
    join(process.cwd(), "apps/desktop/resources/icon.png"),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const icon = nativeImage.createFromPath(path);
    if (!icon.isEmpty()) return icon;
  }
  return undefined;
}

function formatImportantBadgeCount(count: number): string | null {
  if (count <= 0) return null;
  if (count > 99) return "99+";
  return String(count);
}

function drawBadgeIcon(label: string | "dot"): NativeImage {
  const cached = overlayCache.get(label);
  if (cached) return cached;

  const size = 32;
  const canvas = Buffer.alloc(size * size * 4);
  // Simple red circle PNG via nativeImage.createFromDataURL
  const text = label === "dot" ? "" : label;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <circle cx="16" cy="16" r="15" fill="#e11d48"/>
      ${
        text
          ? `<text x="16" y="21" text-anchor="middle" font-size="${
              text.length > 2 ? 11 : 14
            }" font-family="Segoe UI, Arial, sans-serif" font-weight="700" fill="#fff">${text}</text>`
          : ""
      }
    </svg>`;
  const image = nativeImage.createFromDataURL(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
  );
  overlayCache.set(label, image);
  return image;
}

function getMainWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) return focused;
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null;
}

export function registerDesktopNotificationHandlers(): void {
  ipcMain.handle(
    BADGE_CHANNELS.SET,
    (_event, payload: { hasUnread: boolean; importantCount: number }) => {
      if (
        !payload ||
        typeof payload.hasUnread !== "boolean" ||
        typeof payload.importantCount !== "number" ||
        !Number.isFinite(payload.importantCount)
      ) {
        throw new Error("Invalid badge payload");
      }
      const win = getMainWindow();
      if (!win || win.isDestroyed()) return { ok: false };

      if (process.platform === "darwin") {
        const label = formatImportantBadgeCount(payload.importantCount);
        if (label) {
          appDockSetBadge(label);
        } else if (payload.hasUnread) {
          appDockSetBadge("•");
        } else {
          appDockSetBadge("");
        }
      }

      if (process.platform === "win32") {
        if (payload.importantCount > 0) {
          const label = formatImportantBadgeCount(payload.importantCount) ?? "1";
          win.setOverlayIcon(drawBadgeIcon(label), `${payload.importantCount} important`);
        } else if (payload.hasUnread) {
          win.setOverlayIcon(drawBadgeIcon("dot"), "Unread messages");
        } else {
          win.setOverlayIcon(null, "");
        }
      }

      return { ok: true };
    },
  );

  ipcMain.handle(
    BADGE_CHANNELS.NOTIFY,
    (
      event,
      payload: {
        title: string;
        body: string;
        notificationId: string;
        command: DeepLinkCommand;
        conversationSecurityMode:
          | "SERVER_ENCRYPTED"
          | "END_TO_END_ENCRYPTED"
          | null;
        silent?: boolean;
      },
    ) => {
      if (
        !payload ||
        typeof payload.title !== "string" ||
        payload.title.length > 200 ||
        typeof payload.body !== "string" ||
        payload.body.length > 1_000 ||
        typeof payload.notificationId !== "string" ||
        !payload.notificationId ||
        payload.notificationId.length > 200 ||
        ![
          null,
          "SERVER_ENCRYPTED",
          "END_TO_END_ENCRYPTED",
        ].includes(payload.conversationSecurityMode) ||
        (payload.silent !== undefined && typeof payload.silent !== "boolean")
      ) {
        throw new Error("Invalid desktop notification payload");
      }
      validateDeepLinkCommand(payload.command);
      if (!rememberStableNotification(shownNotifications, payload.notificationId)) {
        return { ok: true, deduplicated: true };
      }
      if (!Notification.isSupported()) return { ok: false, reason: "unsupported" };

      const icon = resolveNotificationIcon();
      const forceGeneric =
        isScreenLocked() ||
        payload.conversationSecurityMode === "END_TO_END_ENCRYPTED";
      const notification = new Notification({
        title: forceGeneric ? ORRBIT_PRODUCT_NAME : payload.title || ORRBIT_PRODUCT_NAME,
        body:
          payload.conversationSecurityMode === "END_TO_END_ENCRYPTED"
            ? "New encrypted message"
            : forceGeneric
              ? "You have a new notification"
              : payload.body,
        silent: Boolean(payload.silent),
        ...(icon ? { icon } : {}),
      });

      notification.on("click", () => {
        const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow();
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          win.webContents.send(BADGE_CHANNELS.CLICK, {
            notificationId: payload.notificationId,
            command: payload.command,
          });
        }
      });

      notification.show();
      return { ok: true };
    },
  );
}

function appDockSetBadge(text: string): void {
  app.dock?.setBadge(text);
}
