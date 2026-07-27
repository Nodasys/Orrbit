import { existsSync } from "node:fs";
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  Notification,
  screen,
  Tray,
  type MenuItemConstructorOptions,
  type NativeImage,
  type Rectangle,
  type Task,
} from "electron";
import type {
  DesktopNativeAction,
  MachineSettings,
} from "../preload/bridge-types.js";
import {
  aggregateByteProgress,
  badgeLabel,
  DEFAULT_DESKTOP_STATE,
  isNotificationPauseActive,
  pauseEnd,
  pauseRemaining,
  sanitizeDesktopState,
  shouldFlashForAttention,
  tooltipFor,
  visibleRecentConversations,
  windowCloseAction,
  type ByteProgress,
  type DesktopRendererState,
  type ManualPresence,
} from "./desktop-integration-core.js";
import {
  onMachineSettingsChanged,
  updateMachineSettings,
} from "./machine-settings.js";
import { DESKTOP_INTEGRATION_CHANNELS } from "./desktop-integration-channels.js";

const STATUS_LABELS: Record<ManualPresence, string> = {
  online: "Online",
  away: "Away",
  do_not_disturb: "Do Not Disturb",
  invisible: "Invisible",
};

function intersects(a: Rectangle, b: Rectangle): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function overlayIcon(label: string): NativeImage {
  const text =
    label === "dot"
      ? ""
      : `<text x="16" y="21" text-anchor="middle" font-size="${label.length > 1 ? 11 : 15}" font-family="Segoe UI" font-weight="700" fill="white">${label}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#e11d48"/>${text}</svg>`;
  return nativeImage.createFromDataURL(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
  );
}

export class DesktopIntegration {
  private tray: Tray | null = null;
  private state: DesktopRendererState = DEFAULT_DESKTOP_STATE;
  private settings: MachineSettings;
  private isQuitting = false;
  private tooltip = "";
  private clickTimer: NodeJS.Timeout | null = null;
  private pauseTimer: NodeJS.Timeout | null = null;
  private detachSettings: (() => void) | null = null;
  private flashing = false;
  private lastBadge = "";
  private lastJumpListKey = "";
  private lastLoginKey = "";
  private progress = new Map<string, ByteProgress>();

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly iconPath: string | undefined,
    settings: MachineSettings,
  ) {
    this.settings = settings;
  }

  initialize(): void {
    this.detachSettings = onMachineSettingsChanged((settings) => {
      this.settings = settings;
      this.applySettings();
    });
    this.applySettings();
  }

  attachWindow(win: BrowserWindow): void {
    win.on("close", (event) => {
      const behavior = this.closeBehavior();
      const action = windowCloseAction({
        isQuitting: this.isQuitting,
        behavior,
        hasTray: Boolean(this.tray),
      });
      if (action === "allow") return;
      if (action === "quit") {
        this.quit();
        return;
      }
      event.preventDefault();
      if (action === "minimize") {
        win.minimize();
      } else {
        win.hide();
        this.explainTrayOnce();
      }
    });
    // Windows sends these before closing windows during logout/shutdown.
    const onWindowsSessionEnd = win.on.bind(win) as (
      event: string,
      listener: () => void,
    ) => BrowserWindow;
    onWindowsSessionEnd("query-session-end", () => this.markQuitting());
    onWindowsSessionEnd("session-end", () => this.markQuitting());
    win.on("focus", () => {
      if (this.flashing) {
        win.flashFrame(false);
        this.flashing = false;
      }
    });
    this.applyTaskbar();
  }

  markQuitting(): void {
    this.isQuitting = true;
  }

  updateState(value: unknown): DesktopRendererState {
    const next = sanitizeDesktopState(value);
    if (JSON.stringify(next) === JSON.stringify(this.state)) return this.state;
    this.state = next;
    this.refreshNativeState();
    return this.state;
  }

  handleLaunchAction(
    action: "new-message" | "open-unread" | "open-settings" | "quit" | null,
  ): void {
    if (action === "quit") {
      this.quit();
      return;
    }
    this.showWindow();
    if (action) this.sendAction({ type: action });
  }

  requestAttention(value: unknown): void {
    if (!value || typeof value !== "object") throw new Error("Invalid attention request");
    const input = value as { important?: unknown; muted?: unknown };
    if (typeof input.important !== "boolean" || typeof input.muted !== "boolean") {
      throw new Error("Invalid attention request");
    }
    const win = this.getWindow();
    if (
      !win ||
      win.isDestroyed() ||
      !shouldFlashForAttention({
        focused: win.isFocused(),
        muted: input.muted || isNotificationPauseActive(this.settings.notificationPauseUntil),
        doNotDisturb: this.state.presence === "do_not_disturb",
        enabled: this.settings.flashTaskbar,
        important: input.important,
      }) ||
      this.flashing
    ) {
      return;
    }
    win.flashFrame(true);
    this.flashing = true;
  }

  setProgress(id: string, progress: ByteProgress | null): void {
    if (progress) this.progress.set(id, progress);
    else this.progress.delete(id);
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return;
    const combined = aggregateByteProgress([...this.progress.values()]);
    if (!combined) {
      win.setProgressBar(-1);
    } else {
      win.setProgressBar(combined.value, { mode: combined.state });
    }
  }

  showWindow(): void {
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    this.ensureVisible(win);
    win.show();
    win.focus();
  }

  toggleWindow(): void {
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isFocused() && win.isVisible() && !win.isMinimized()) {
      win.hide();
    } else {
      this.showWindow();
    }
  }

  quit(): void {
    if (this.isQuitting) return;
    this.isQuitting = true;
    app.quit();
  }

  destroy(): void {
    this.isQuitting = true;
    this.detachSettings?.();
    this.detachSettings = null;
    if (this.clickTimer) clearTimeout(this.clickTimer);
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.clickTimer = null;
    this.pauseTimer = null;
    this.tray?.destroy();
    this.tray = null;
    this.progress.clear();
  }

  private closeBehavior(): Exclude<MachineSettings["closeBehavior"], "ask"> {
    if (this.settings.closeBehavior !== "ask") return this.settings.closeBehavior;
    const win = this.getWindow();
    if (!win) return "tray";
    const response = dialog.showMessageBoxSync(win, {
      type: "question",
      title: "Close Orrbit",
      message: "What should Orrbit do?",
      buttons: ["Minimize to tray", "Minimize to taskbar", "Quit"],
      defaultId: 0,
      cancelId: 0,
    });
    return response === 2 ? "quit" : response === 1 ? "taskbar" : "tray";
  }

  private ensureVisible(win: BrowserWindow): void {
    const bounds = win.getBounds();
    if (screen.getAllDisplays().some((display) => intersects(bounds, display.workArea))) return;
    const area = screen.getPrimaryDisplay().workArea;
    win.setBounds({
      x: area.x + Math.max(0, Math.floor((area.width - bounds.width) / 2)),
      y: area.y + Math.max(0, Math.floor((area.height - bounds.height) / 2)),
      width: Math.min(bounds.width, area.width),
      height: Math.min(bounds.height, area.height),
    });
  }

  private applySettings(): void {
    if (this.settings.showTray) this.ensureTray();
    else {
      this.tray?.destroy();
      this.tray = null;
    }
    const loginKey = `${this.settings.startWithWindows}:${this.settings.startMinimized}`;
    if (loginKey !== this.lastLoginKey) {
      this.lastLoginKey = loginKey;
      try {
        app.setLoginItemSettings({
          openAtLogin: this.settings.startWithWindows,
          args: this.settings.startMinimized ? ["--hidden"] : [],
        });
      } catch (error) {
        console.warn("Could not update Windows startup setting", error);
      }
    }
    this.schedulePauseExpiry();
    this.updateJumpList();
    this.refreshNativeState();
  }

  private ensureTray(): void {
    if (this.tray) return;
    if (!this.iconPath || !existsSync(this.iconPath)) {
      console.warn("Orrbit tray icon is missing");
      return;
    }
    const icon = nativeImage.createFromPath(this.iconPath);
    if (icon.isEmpty()) {
      console.warn("Orrbit tray icon could not be loaded");
      return;
    }
    this.tray = new Tray(icon);
    this.tray.on("click", () => {
      if (this.clickTimer) clearTimeout(this.clickTimer);
      this.clickTimer = setTimeout(() => {
        this.clickTimer = null;
        this.toggleWindow();
      }, 220);
    });
    this.tray.on("double-click", () => {
      if (this.clickTimer) clearTimeout(this.clickTimer);
      this.clickTimer = null;
      this.showWindow();
    });
    this.refreshNativeState();
  }

  private refreshNativeState(): void {
    this.rebuildMenu();
    this.applyTaskbar();
    this.updateJumpList();
    const nextTooltip = tooltipFor(this.state, this.settings.notificationPauseUntil);
    if (this.tray && nextTooltip !== this.tooltip) {
      this.tray.setToolTip(nextTooltip);
      this.tooltip = nextTooltip;
    }
  }

  private rebuildMenu(): void {
    if (!this.tray) return;
    const authenticated = this.state.authenticated;
    const paused = isNotificationPauseActive(this.settings.notificationPauseUntil);
    const recent = visibleRecentConversations({
      recent: this.state.recent,
      locked: this.state.locked,
      enabled: authenticated && this.settings.showRecentSystemConversations,
    });
    const presence = (status: ManualPresence): MenuItemConstructorOptions => ({
      label: STATUS_LABELS[status],
      type: "radio",
      checked: this.state.presence === status,
      enabled: authenticated,
      click: () => this.sendAction({ type: "set-presence", status }),
    });
    const pause = (
      label: string,
      duration: Parameters<typeof pauseEnd>[0],
    ): MenuItemConstructorOptions => ({
      label,
      click: () => void updateMachineSettings({ notificationPauseUntil: pauseEnd(duration) }),
    });

    const template: MenuItemConstructorOptions[] = [
      { label: "Open Orrbit", click: () => this.showWindow() },
      {
        label:
          this.state.connection === "connected"
            ? `${this.state.unreadCount} unread message${this.state.unreadCount === 1 ? "" : "s"}`
            : this.state.connection === "connecting"
              ? "Reconnecting…"
              : "Offline",
        enabled: false,
      },
      { type: "separator" },
      {
        label: "New message",
        enabled: !this.state.locked,
        click: () => {
          this.showWindow();
          this.sendAction({ type: "new-message" });
        },
      },
      {
        label: "Recent conversations",
        enabled: recent.length > 0,
        submenu: recent.map((item) => ({
          label: `${item.unreadCount > 0 ? "● " : ""}${item.label}`,
          click: () => {
            this.showWindow();
            this.sendAction({ type: "open-recent", id: item.id, kind: item.kind });
          },
        })),
      },
      { type: "separator" },
      {
        label: "Status",
        submenu: [
          presence("online"),
          presence("away"),
          presence("do_not_disturb"),
          presence("invisible"),
        ],
      },
      {
        label: paused
          ? `Notifications paused${pauseRemaining(this.settings.notificationPauseUntil)}`
          : "Pause notifications",
        submenu: [
          pause("15 minutes", "15m"),
          pause("1 hour", "1h"),
          pause("8 hours", "8h"),
          pause("Until tomorrow", "tomorrow"),
          pause("Until resumed", "indefinite"),
          { type: "separator" },
          {
            label: "Resume notifications",
            enabled: paused,
            click: () => void updateMachineSettings({ notificationPauseUntil: null }),
          },
        ],
      },
      {
        label: "Lock Orrbit (unavailable)",
        enabled: false,
      },
      {
        label: "Start Orrbit with Windows",
        type: "checkbox",
        checked: this.settings.startWithWindows,
        click: (item) => void updateMachineSettings({ startWithWindows: item.checked }),
      },
      {
        label: "Check for updates",
        enabled: true,
        click: () => this.sendAction({ type: "check-updates" }),
      },
      {
        label: "Settings",
        click: () => {
          this.showWindow();
          this.sendAction({ type: "open-settings" });
        },
      },
      { type: "separator" },
      { label: "Quit Orrbit", click: () => this.quit() },
    ];
    this.tray.setContextMenu(Menu.buildFromTemplate(template));
  }

  private applyTaskbar(): void {
    const win = this.getWindow();
    if (!win || win.isDestroyed() || process.platform !== "win32") return;
    const label = this.state.showTaskbarBadge
      ? badgeLabel(this.state.unreadCount, this.state.hasUnread)
      : null;
    if ((label ?? "") === this.lastBadge) return;
    this.lastBadge = label ?? "";
    win.setOverlayIcon(
      label ? overlayIcon(label) : null,
      label ? `${this.state.unreadCount || 1} unread messages` : "",
    );
  }

  private updateJumpList(): void {
    if (process.platform !== "win32") return;
    const key = `${this.settings.enableJumpList}:${this.state.locked}:${this.iconPath ?? ""}`;
    if (key === this.lastJumpListKey) return;
    this.lastJumpListKey = key;
    if (!this.settings.enableJumpList || this.state.locked) {
      app.setUserTasks([]);
      return;
    }
    const iconPath = this.iconPath ?? process.execPath;
    const task = (
      title: string,
      description: string,
      action?: string,
    ): Task => ({
      program: process.execPath,
      arguments: action ? `--action=${action}` : "",
      iconPath,
      iconIndex: 0,
      title,
      description,
    });
    app.setUserTasks([
      task("Open Orrbit", "Open Orrbit"),
      task("New message", "Start a new message", "new-message"),
      task("Open unread messages", "Open unread messages", "open-unread"),
      task("Settings", "Open Orrbit settings", "open-settings"),
      task("Quit Orrbit", "Fully quit Orrbit", "quit"),
    ]);
  }

  private sendAction(action: DesktopNativeAction): void {
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return;
    win.webContents.send(DESKTOP_INTEGRATION_CHANNELS.ACTION, action);
  }

  private schedulePauseExpiry(): void {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    const pauseUntil = this.settings.notificationPauseUntil;
    if (!pauseUntil || pauseUntil === "indefinite") return;
    const delay = Date.parse(pauseUntil) - Date.now();
    if (!Number.isFinite(delay) || delay <= 0) {
      void updateMachineSettings({ notificationPauseUntil: null });
      return;
    }
    this.pauseTimer = setTimeout(
      () => this.schedulePauseExpiry(),
      Math.min(delay, 2_147_483_647),
    );
  }

  private explainTrayOnce(): void {
    if (this.settings.trayExplanationShown || !Notification.isSupported()) return;
    void updateMachineSettings({ trayExplanationShown: true });
    new Notification({
      title: "Orrbit is still running",
      body: "Orrbit is in the notification area so you can continue receiving messages.",
      icon: this.iconPath,
    }).show();
  }
}
