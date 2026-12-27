import type { ManualPresenceStatus } from "@orrbit/shared";
import { applyAppearance } from "../lib/appearance.js";
import { copyToClipboard } from "../lib/clipboard.js";
import { isWebClient } from "../lib/config.js";
import { socketManager } from "../lib/socket.js";
import { SETTINGS_NAV } from "../settings/navigation.js";
import { useChatStore } from "../store/chat.js";
import { useDmStore } from "../store/dm.js";
import { buildReplyTarget, useMessageUiStore } from "../store/messageUi.js";
import { useSettingsStore } from "../store/settings.js";
import { useTabsStore } from "../store/tabs.js";
import { useUiStore } from "../store/ui.js";
import { isInCall, useVoiceStore } from "../store/voice.js";
import { dispatchComposerCommand } from "./composer-bridge.js";
import { chord } from "./keys.js";
import { useNavigationHistoryStore } from "./navigation-history.js";
import { useCommandPaletteStore } from "./palette-store.js";
import { registerCommands, unregisterCommand } from "./registry.js";
import type { CommandDefinition, PlatformBindings } from "./types.js";

function openChannelPanel(panel: "pinned" | "favorites"): void {
  const ui = useUiStore.getState();
  if (ui.activeView === "dm" && ui.activeSelection?.kind === "dm" && ui.activeSelection.id) {
    const dm = useDmStore.getState();
    if (panel === "pinned") dm.setPinnedPanelOpen(true);
    else dm.setFavoritesPanelOpen(true);
    return;
  }
  if (ui.activeSelection?.kind !== "channel") return;
  const chat = useChatStore.getState();
  if (panel === "pinned") chat.setPinnedPanelOpen(true);
  else chat.setFavoritesPanelOpen(true);
}

type CallCommandId = "toggleMic" | "toggleDeafen" | "toggleCamera" | "shareScreen" | "hangUp";

function runCallCommand(id: CallCommandId): void {
  const voice = useVoiceStore.getState();
  const session = voice.session;
  if (!isInCall()) return;
  if (id === "toggleMic") void voice.setMuted(!session.selfMuted);
  else if (id === "toggleDeafen") void voice.setDeafened(!session.selfDeafened);
  else if (id === "toggleCamera") void voice.setCamera(!session.cameraEnabled);
  else if (id === "hangUp") void voice.leave();
  else if (session.screenShareEnabled) void voice.setScreenShare(false);
  else void voice.openScreenSharePicker();
}

function mod(
  code: string,
  extras: Partial<{ shift: boolean; alt: boolean }> = {},
): PlatformBindings {
  return {
    default: chord(code, { ctrlOrMeta: true, shift: extras.shift, alt: extras.alt }),
  };
}

function plain(
  code: string,
  extras: Partial<{ shift: boolean; alt: boolean; ctrlOrMeta: boolean }> = {},
): PlatformBindings {
  return { default: chord(code, extras) };
}

function none(): PlatformBindings {
  return { default: null };
}

function clampZoom(value: number): number {
  return Math.min(1.25, Math.max(0.85, Math.round(value * 100) / 100));
}

async function patchZoom(delta: number): Promise<void> {
  const machine = useSettingsStore.getState().machine;
  if (!machine) return;
  const interfaceZoom = clampZoom(machine.interfaceZoom + delta);
  await useSettingsStore.getState().updateMachine({ interfaceZoom });
  applyAppearance({ ...machine, interfaceZoom });
}

function applyNavEntry(entry: {
  selection: import("../store/ui.js").ActiveSelection;
  view: "workspace" | "dm";
}): void {
  const ui = useUiStore.getState();
  if (entry.view === "dm" || entry.selection?.kind === "dm") {
    ui.selectDm(entry.selection?.kind === "dm" ? entry.selection.id : null);
    return;
  }
  if (entry.selection?.kind === "channel") {
    void useChatStore.getState().selectChannel(entry.selection.id);
    ui.selectChannel(entry.selection.id);
    return;
  }
  if (entry.selection?.kind === "conversation") {
    ui.selectConversation(entry.selection.id);
  }
}

function channelMessages(): import("@orrbit/shared").MessageDTO[] {
  const channelId = useChatStore.getState().activeChannelId;
  if (!channelId) return [];
  return useChatStore.getState().messagesByChannel[channelId] ?? [];
}

function selectMessageByOffset(delta: number): void {
  const messages = channelMessages();
  if (messages.length === 0) return;
  const currentId = useMessageUiStore.getState().selectedMessageId;
  let index = messages.findIndex((m) => m.id === currentId);
  if (index < 0) index = delta > 0 ? -1 : messages.length;
  const next = messages[Math.min(messages.length - 1, Math.max(0, index + delta))];
  if (!next) return;
  useMessageUiStore.getState().setSelectedMessage(next.id, next.channelId);
  useMessageUiStore.getState().setHighlightMessageId(next.id);
}

const definitions: CommandDefinition[] = [
  // —— Application ——
  {
    id: "app.openCommandPalette",
    labelKey: "commands.app.openCommandPalette.label",
    descriptionKey: "commands.app.openCommandPalette.description",
    category: "application",
    defaultBindings: mod("KeyK"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["palette", "search", "commands", "goto"],
    allowInInput: true,
    execute: () => useCommandPaletteStore.getState().openPalette(),
  },
  {
    id: "app.openSettings",
    labelKey: "commands.app.openSettings.label",
    descriptionKey: "commands.app.openSettings.description",
    category: "application",
    defaultBindings: mod("Comma"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["preferences", "options"],
    allowInInput: true,
    execute: () => useUiStore.getState().openSettings(),
  },
  {
    id: "app.openKeyboardShortcuts",
    labelKey: "commands.app.openKeyboardShortcuts.label",
    descriptionKey: "commands.app.openKeyboardShortcuts.description",
    category: "settings",
    defaultBindings: {
      default: chord("Backslash", { ctrlOrMeta: true, shift: true }),
    },
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["hotkeys", "bindings", "shortcuts"],
    allowInInput: true,
    execute: () => useUiStore.getState().openSettings("help.shortcuts"),
  },
  {
    id: "app.toggleFullscreen",
    labelKey: "commands.app.toggleFullscreen.label",
    category: "application",
    defaultBindings: plain("F11"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["fullscreen"],
    execute: async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    },
  },
  {
    id: "app.zoomIn",
    labelKey: "commands.app.zoomIn.label",
    category: "application",
    defaultBindings: mod("Equal"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    allowRepeat: true,
    execute: () => void patchZoom(0.05),
  },
  {
    id: "app.zoomOut",
    labelKey: "commands.app.zoomOut.label",
    category: "application",
    defaultBindings: mod("Minus"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    allowRepeat: true,
    execute: () => void patchZoom(-0.05),
  },
  {
    id: "app.zoomReset",
    labelKey: "commands.app.zoomReset.label",
    category: "application",
    defaultBindings: mod("Digit0"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: async () => {
      const machine = useSettingsStore.getState().machine;
      if (!machine) return;
      await useSettingsStore.getState().updateMachine({ interfaceZoom: 1 });
      applyAppearance({ ...machine, interfaceZoom: 1 });
    },
  },
  {
    id: "app.dismiss",
    labelKey: "commands.app.dismiss.label",
    descriptionKey: "commands.app.dismiss.description",
    category: "application",
    defaultBindings: plain("Escape"),
    contexts: ["global", "modal", "overlay", "composer", "settings"],
    customizable: false,
    paletteVisible: false,
    allowInInput: true,
    execute: () => {
      // Escape is primarily handled by dismiss stack in the listener.
      const ui = useUiStore.getState();
      if (ui.activeView === "settings") ui.closeSettings();
      else if (useMessageUiStore.getState().replyTarget) {
        useMessageUiStore.getState().setReplyTarget(null);
      } else if (useMessageUiStore.getState().selectedMessageId) {
        useMessageUiStore.getState().setSelectedMessage(null);
      }
    },
  },

  // —— Navigation ——
  {
    id: "navigation.goBack",
    labelKey: "commands.navigation.goBack.label",
    category: "navigation",
    defaultBindings: plain("ArrowLeft", { alt: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["back", "history"],
    isAvailable: () => useNavigationHistoryStore.getState().canBack(),
    execute: () => {
      const entry = useNavigationHistoryStore.getState().back();
      if (entry) applyNavEntry(entry);
    },
  },
  {
    id: "navigation.goForward",
    labelKey: "commands.navigation.goForward.label",
    category: "navigation",
    defaultBindings: plain("ArrowRight", { alt: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["forward", "history"],
    isAvailable: () => useNavigationHistoryStore.getState().canForward(),
    execute: () => {
      const entry = useNavigationHistoryStore.getState().forward();
      if (entry) applyNavEntry(entry);
    },
  },
  {
    id: "navigation.newTab",
    labelKey: "commands.navigation.newTab.label",
    category: "navigation",
    defaultBindings: mod("KeyT"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["tab", "new"],
    allowInInput: true,
    execute: () => useTabsStore.getState().openTab(),
  },
  {
    id: "navigation.closeTab",
    labelKey: "commands.navigation.closeTab.label",
    category: "navigation",
    defaultBindings: mod("KeyW"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["tab", "close"],
    allowInInput: true,
    execute: () => {
      const tabs = useTabsStore.getState();
      tabs.closeTab(tabs.activeId);
    },
  },
  {
    id: "navigation.nextTab",
    labelKey: "commands.navigation.nextTab.label",
    category: "navigation",
    defaultBindings: mod("Tab"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["tab", "next"],
    allowInInput: true,
    allowRepeat: true,
    execute: () => useTabsStore.getState().cycle(1),
  },
  {
    id: "navigation.previousTab",
    labelKey: "commands.navigation.previousTab.label",
    category: "navigation",
    defaultBindings: mod("Tab", { shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["tab", "previous"],
    allowInInput: true,
    allowRepeat: true,
    execute: () => useTabsStore.getState().cycle(-1),
  },
  {
    id: "navigation.goToConversation",
    labelKey: "commands.navigation.goToConversation.label",
    category: "navigation",
    defaultBindings: mod("KeyG"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["goto", "channel", "jump"],
    allowInInput: true,
    execute: () => useCommandPaletteStore.getState().openPalette(""),
  },
  {
    id: "navigation.previousChannel",
    labelKey: "commands.navigation.previousChannel.label",
    category: "navigation",
    defaultBindings: plain("ArrowUp", { alt: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void switchChannel(-1),
  },
  {
    id: "navigation.nextChannel",
    labelKey: "commands.navigation.nextChannel.label",
    category: "navigation",
    defaultBindings: plain("ArrowDown", { alt: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void switchChannel(1),
  },
  {
    id: "navigation.previousUnread",
    labelKey: "commands.navigation.previousUnread.label",
    category: "navigation",
    defaultBindings: plain("ArrowUp", { alt: true, shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void switchChannel(-1, true),
  },
  {
    id: "navigation.nextUnread",
    labelKey: "commands.navigation.nextUnread.label",
    category: "navigation",
    defaultBindings: plain("ArrowDown", { alt: true, shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void switchChannel(1, true),
  },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
    (n): CommandDefinition => ({
      id: `navigation.workspace.${n}`,
      labelKey: "commands.navigation.workspaceSlot.label",
      category: "navigation",
      defaultBindings: mod(`Digit${n}`),
      contexts: ["global"],
      customizable: true,
      paletteVisible: n <= 3,
      keywords: ["workspace", String(n)],
      allowInInput: true,
      isAvailable: () => Boolean(useChatStore.getState().workspaces[n - 1]),
      execute: async () => {
        const workspace = useChatStore.getState().workspaces[n - 1];
        if (workspace) await useChatStore.getState().selectWorkspace(workspace.id);
      },
    }),
  ),

  // —— Search ——
  {
    id: "search.currentView",
    labelKey: "commands.search.currentView.label",
    category: "search",
    defaultBindings: mod("KeyF"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["find", "search"],
    allowInInput: true,
    execute: () => {
      // Inside a workspace, search its messages; elsewhere fall back to the palette.
      const ui = useUiStore.getState();
      if (ui.activeView === "workspace" && useChatStore.getState().activeWorkspaceId) {
        ui.setWorkspaceSearchOpen(true);
        return;
      }
      useCommandPaletteStore.getState().openPalette("");
    },
  },
  {
    id: "conversation.search",
    labelKey: "commands.conversation.search.label",
    category: "search",
    defaultBindings: mod("KeyF", { shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => useCommandPaletteStore.getState().openPalette("message "),
  },
  {
    id: "search.mentions",
    labelKey: "commands.search.mentions.label",
    category: "search",
    defaultBindings: mod("KeyM", { shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["mentions", "@"],
    allowInInput: true,
    execute: () => useUiStore.getState().setFilterPanelOpen(true),
  },
  {
    id: "search.notifications",
    labelKey: "commands.search.notifications.label",
    category: "search",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["notifications", "inbox"],
    execute: () => useUiStore.getState().openSettings("application.notifications"),
  },
  {
    id: "search.inbox",
    labelKey: "commands.search.inbox.label",
    category: "search",
    // Ctrl+Shift+I reserved for DevTools when developer mode is on — leave unbound by default.
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["inbox"],
    execute: () => {
      useUiStore.getState().showInbox();
      useUiStore.getState().setFilterPanelOpen(false);
    },
  },

  // —— Read state ——
  {
    id: "read.markConversationRead",
    labelKey: "commands.read.markConversationRead.label",
    category: "conversation",
    defaultBindings: mod("KeyA", { shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["read", "mark"],
    allowInInput: true,
    isAvailable: () => Boolean(useChatStore.getState().activeChannelId),
    execute: async () => {
      const { useNotificationStore } = await import("../store/notifications.js");
      await useNotificationStore.getState().markActiveChannelRead();
    },
  },
  {
    id: "read.markWorkspaceRead",
    labelKey: "commands.read.markWorkspaceRead.label",
    category: "conversation",
    defaultBindings: {
      default: chord("KeyA", { ctrlOrMeta: true, alt: true }),
    },
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: async () => {
      const { useNotificationStore } = await import("../store/notifications.js");
      await useNotificationStore.getState().markActiveChannelRead();
    },
  },
  {
    id: "read.markEverythingRead",
    labelKey: "commands.read.markEverythingRead.label",
    category: "conversation",
    defaultBindings: mod("KeyL", { shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["read all"],
    execute: async () => {
      const { useNotificationStore } = await import("../store/notifications.js");
      await useNotificationStore.getState().markActiveChannelRead();
    },
  },
  {
    id: "read.jumpFirstUnread",
    labelKey: "commands.read.jumpFirstUnread.label",
    category: "conversation",
    defaultBindings: mod("KeyG", { shift: true }),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => {
      const messages = channelMessages();
      const first = messages[0];
      if (first) {
        useMessageUiStore.getState().setSelectedMessage(first.id, first.channelId);
        useMessageUiStore.getState().setHighlightMessageId(first.id);
      }
    },
  },

  // —— DMs ——
  {
    id: "dm.open",
    labelKey: "commands.dm.open.label",
    category: "navigation",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["dm", "direct", "messages"],
    execute: () => useUiStore.getState().selectDm(null),
  },
  {
    id: "dm.new",
    labelKey: "commands.dm.new.label",
    category: "navigation",
    defaultBindings: mod("KeyN"),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    keywords: ["new dm", "private"],
    allowInInput: true,
    execute: () => useUiStore.getState().selectDm(null),
  },
  {
    id: "dm.unread",
    labelKey: "commands.dm.unread.label",
    category: "navigation",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => useUiStore.getState().selectDm(null),
  },
  {
    id: "dm.requests",
    labelKey: "commands.dm.requests.label",
    category: "navigation",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => useUiStore.getState().selectDm(null),
  },
  {
    id: "dm.contacts",
    labelKey: "commands.dm.contacts.label",
    category: "navigation",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => useUiStore.getState().selectDm(null),
  },

  // —— Composer (defer Enter to component) ——
  {
    id: "composer.send",
    labelKey: "commands.composer.send.label",
    category: "composer",
    defaultBindings: plain("Enter"),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    keywords: ["send"],
    allowInInput: true,
    deferToTarget: true,
    execute: () => dispatchComposerCommand("send"),
  },
  {
    id: "composer.newline",
    labelKey: "commands.composer.newline.label",
    category: "composer",
    defaultBindings: plain("Enter", { shift: true }),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    deferToTarget: true,
    execute: () => dispatchComposerCommand("newline"),
  },
  {
    id: "composer.cancel",
    labelKey: "commands.composer.cancel.label",
    category: "composer",
    defaultBindings: plain("Escape"),
    contexts: ["composer"],
    customizable: false,
    paletteVisible: false,
    allowInInput: true,
    execute: () => {
      const ui = useMessageUiStore.getState();
      if (ui.replyTarget) ui.setReplyTarget(null);
      else dispatchComposerCommand("cancel");
    },
  },
  {
    id: "message.editLastOwn",
    labelKey: "commands.message.editLastOwn.label",
    category: "composer",
    defaultBindings: plain("ArrowUp"),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("editLastOwn"),
  },
  {
    id: "composer.formatBold",
    labelKey: "commands.composer.formatBold.label",
    category: "composer",
    defaultBindings: mod("KeyB"),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatBold"),
  },
  {
    id: "composer.formatItalic",
    labelKey: "commands.composer.formatItalic.label",
    category: "composer",
    defaultBindings: mod("KeyI"),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatItalic"),
  },
  {
    id: "composer.formatUnderline",
    labelKey: "commands.composer.formatUnderline.label",
    category: "composer",
    defaultBindings: mod("KeyU"),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatUnderline"),
  },
  {
    id: "composer.formatStrike",
    labelKey: "commands.composer.formatStrike.label",
    category: "composer",
    defaultBindings: mod("KeyS", { shift: true }),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatStrike"),
  },
  {
    id: "composer.formatCode",
    labelKey: "commands.composer.formatCode.label",
    category: "composer",
    defaultBindings: mod("KeyE"),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatCode"),
  },
  {
    id: "composer.formatCodeBlock",
    labelKey: "commands.composer.formatCodeBlock.label",
    category: "composer",
    defaultBindings: mod("KeyC", { shift: true }),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatCodeBlock"),
  },
  {
    id: "composer.formatOrderedList",
    labelKey: "commands.composer.formatOrderedList.label",
    category: "composer",
    defaultBindings: mod("Digit7", { shift: true }),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatOrderedList"),
  },
  {
    id: "composer.formatBulletList",
    labelKey: "commands.composer.formatBulletList.label",
    category: "composer",
    defaultBindings: mod("Digit8", { shift: true }),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatBulletList"),
  },
  {
    id: "composer.formatQuote",
    labelKey: "commands.composer.formatQuote.label",
    category: "composer",
    defaultBindings: mod("Period", { shift: true }),
    contexts: ["composer"],
    customizable: true,
    paletteVisible: true,
    allowInInput: true,
    execute: () => dispatchComposerCommand("formatQuote"),
  },
  {
    id: "composer.undo",
    labelKey: "commands.composer.undo.label",
    category: "composer",
    defaultBindings: mod("KeyZ"),
    contexts: ["composer"],
    customizable: false,
    paletteVisible: false,
    allowInInput: true,
    deferToTarget: true,
    execute: () => dispatchComposerCommand("undo"),
  },
  {
    id: "composer.redo",
    labelKey: "commands.composer.redo.label",
    category: "composer",
    defaultBindings: {
      default: chord("KeyZ", { ctrlOrMeta: true, shift: true }),
      mac: chord("KeyZ", { ctrlOrMeta: true, shift: true }),
    },
    contexts: ["composer"],
    customizable: false,
    paletteVisible: false,
    allowInInput: true,
    deferToTarget: true,
    execute: () => dispatchComposerCommand("redo"),
  },

  // —— Message actions ——
  {
    id: "message.reply",
    labelKey: "commands.message.reply.label",
    category: "message",
    defaultBindings: plain("KeyR"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    keywords: ["reply"],
    isAvailable: () => Boolean(useMessageUiStore.getState().selectedMessageId),
    execute: () => {
      const { selectedMessageId, selectedMessageChannelId } = useMessageUiStore.getState();
      if (!selectedMessageId || !selectedMessageChannelId) return;
      const messages = useChatStore.getState().messagesByChannel[selectedMessageChannelId] ?? [];
      const message = messages.find((m) => m.id === selectedMessageId);
      if (!message) return;
      const author =
        message.author.displayName ||
        useChatStore.getState().getMemberDisplayName(message.author.id, "User");
      useMessageUiStore.getState().setReplyTarget(buildReplyTarget(message, author));
    },
  },
  {
    id: "message.edit",
    labelKey: "commands.message.edit.label",
    category: "message",
    defaultBindings: plain("KeyE"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    isAvailable: () => Boolean(useMessageUiStore.getState().selectedMessageId),
    execute: () => {
      window.dispatchEvent(
        new CustomEvent("orrbit:message-command", {
          detail: { name: "edit", messageId: useMessageUiStore.getState().selectedMessageId },
        }),
      );
    },
  },
  {
    id: "message.delete",
    labelKey: "commands.message.delete.label",
    category: "message",
    defaultBindings: plain("Delete"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    isAvailable: () => Boolean(useMessageUiStore.getState().selectedMessageId),
    execute: () => {
      window.dispatchEvent(
        new CustomEvent("orrbit:message-command", {
          detail: { name: "delete", messageId: useMessageUiStore.getState().selectedMessageId },
        }),
      );
    },
  },
  {
    id: "message.pin",
    labelKey: "commands.message.pin.label",
    category: "message",
    defaultBindings: plain("KeyP"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    execute: () => {
      window.dispatchEvent(
        new CustomEvent("orrbit:message-command", {
          detail: { name: "pin", messageId: useMessageUiStore.getState().selectedMessageId },
        }),
      );
    },
  },
  {
    id: "message.save",
    labelKey: "commands.message.save.label",
    category: "message",
    defaultBindings: plain("KeyS"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    execute: () => {
      window.dispatchEvent(
        new CustomEvent("orrbit:message-command", {
          detail: { name: "save", messageId: useMessageUiStore.getState().selectedMessageId },
        }),
      );
    },
  },
  {
    id: "message.copy",
    labelKey: "commands.message.copy.label",
    category: "message",
    defaultBindings: plain("KeyC"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    execute: async () => {
      const { selectedMessageId, selectedMessageChannelId } = useMessageUiStore.getState();
      if (!selectedMessageId || !selectedMessageChannelId) return;
      const message = (
        useChatStore.getState().messagesByChannel[selectedMessageChannelId] ?? []
      ).find((m) => m.id === selectedMessageId);
      if (message?.content) await copyToClipboard(message.content);
    },
  },
  {
    id: "message.copyLink",
    labelKey: "commands.message.copyLink.label",
    category: "message",
    defaultBindings: plain("KeyL"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    execute: async () => {
      const { selectedMessageId, selectedMessageChannelId } = useMessageUiStore.getState();
      if (!selectedMessageId || !selectedMessageChannelId) return;
      const url = `${location.href.split("#")[0]}#message/${selectedMessageChannelId}/${selectedMessageId}`;
      await copyToClipboard(url);
    },
  },
  {
    id: "message.forward",
    labelKey: "commands.message.forward.label",
    category: "message",
    defaultBindings: plain("KeyF"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    isAvailable: () => Boolean(useMessageUiStore.getState().selectedMessageId),
    execute: () => {
      const { selectedMessageId } = useMessageUiStore.getState();
      if (!selectedMessageId) return;
      const store = useUiStore.getState().activeView === "dm" ? useDmStore : useChatStore;
      store.getState().enterSelectionMode([selectedMessageId]);
      store.getState().openForwardPicker([selectedMessageId]);
    },
  },
  {
    id: "message.react",
    labelKey: "commands.message.react.label",
    category: "message",
    defaultBindings: plain("Equal", { shift: true }),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: true,
    keywords: ["emoji", "reaction", "+"],
    execute: () => {
      window.dispatchEvent(
        new CustomEvent("orrbit:message-command", {
          detail: { name: "react", messageId: useMessageUiStore.getState().selectedMessageId },
        }),
      );
    },
  },
  {
    id: "message.selectNext",
    labelKey: "commands.message.selectNext.label",
    category: "message",
    defaultBindings: plain("KeyJ"),
    contexts: ["messageList", "messageSelected"],
    customizable: true,
    paletteVisible: true,
    execute: () => selectMessageByOffset(1),
  },
  {
    id: "message.selectPrevious",
    labelKey: "commands.message.selectPrevious.label",
    category: "message",
    defaultBindings: plain("KeyK"),
    contexts: ["messageList", "messageSelected"],
    customizable: true,
    paletteVisible: true,
    execute: () => selectMessageByOffset(-1),
  },
  {
    id: "message.openActions",
    labelKey: "commands.message.openActions.label",
    category: "message",
    defaultBindings: plain("Enter"),
    contexts: ["messageSelected"],
    customizable: true,
    paletteVisible: false,
    execute: () => {
      window.dispatchEvent(
        new CustomEvent("orrbit:message-command", {
          detail: { name: "menu", messageId: useMessageUiStore.getState().selectedMessageId },
        }),
      );
    },
  },

  // —— View ——
  {
    id: "view.toggleSidebar",
    labelKey: "commands.view.toggleSidebar.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void useUiStore.getState().toggleOperationsDesk(),
  },
  {
    id: "view.toggleMemberList",
    labelKey: "commands.view.toggleMemberList.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: async () => {
      const machine = useSettingsStore.getState().machine;
      if (!machine) return;
      await useSettingsStore.getState().updateMachine({ showMemberList: !machine.showMemberList });
      applyAppearance({ ...machine, showMemberList: !machine.showMemberList });
    },
  },
  {
    id: "view.toggleOperationsDesk",
    labelKey: "commands.view.toggleOperationsDesk.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void useUiStore.getState().toggleOperationsDesk(),
  },
  {
    id: "view.toggleConversationList",
    labelKey: "commands.view.toggleConversationList.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => void useUiStore.getState().toggleConversationsPanel(),
  },
  {
    id: "view.toggleDensity",
    labelKey: "commands.view.toggleDensity.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: async () => {
      const machine = useSettingsStore.getState().machine;
      if (!machine) return;
      const messageDensity = machine.messageDensity === "compact" ? "comfortable" : "compact";
      await useSettingsStore.getState().updateMachine({ messageDensity });
      applyAppearance({ ...machine, messageDensity });
    },
  },
  {
    id: "view.openPinned",
    labelKey: "commands.view.openPinned.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => openChannelPanel("pinned"),
  },
  {
    id: "view.openFavorites",
    labelKey: "commands.view.openFavorites.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => openChannelPanel("favorites"),
  },
  {
    id: "view.openNotificationCenter",
    labelKey: "commands.view.openNotificationCenter.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => useUiStore.getState().openSettings("application.notifications"),
  },
  {
    id: "view.openWorkspaceSettings",
    labelKey: "commands.view.openWorkspaceSettings.label",
    category: "view",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => useUiStore.getState().openSettings("workspace.workspaces"),
  },

  // —— Status ——
  ...(
    [
      ["online", "online"],
      ["away", "away"],
      ["do_not_disturb", "dnd"],
      ["invisible", "invisible"],
    ] as Array<[ManualPresenceStatus, string]>
  ).map(
    ([status, key]): CommandDefinition => ({
      id: `status.set.${key}`,
      labelKey: `commands.status.${key}.label`,
      category: "status",
      defaultBindings: none(),
      contexts: ["global"],
      customizable: true,
      paletteVisible: true,
      keywords: ["presence", status, key],
      execute: () => socketManager.updatePresence(status),
    }),
  ),
  {
    id: "status.muteSounds",
    labelKey: "commands.status.muteSounds.label",
    category: "status",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: async () => {
      const machine = useSettingsStore.getState().machine;
      if (!machine) return;
      await useSettingsStore.getState().updateMachine({
        masterSoundEnabled: !machine.masterSoundEnabled,
      });
    },
  },
  {
    id: "status.muteNotifications",
    labelKey: "commands.status.muteNotifications.label",
    category: "status",
    defaultBindings: none(),
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => useUiStore.getState().openSettings("application.notifications"),
  },

  // —— Calls ——
  ...(
    [
      ["toggleMic", "KeyM"],
      ["toggleDeafen", "KeyD"],
      ["toggleCamera", "KeyV"],
      ["shareScreen", "KeyS"],
      ["hangUp", "KeyH"],
    ] as const
  ).map(
    ([id, key]): CommandDefinition => ({
      id: `call.${id}`,
      labelKey: `commands.call.${id}.label`,
      category: "call",
      defaultBindings: mod(key, { alt: true }),
      contexts: ["call"],
      customizable: true,
      paletteVisible: true,
      featureFlag: id === "toggleCamera" ? "videoCalls" : "voiceCalls",
      unavailableReasonKey: "commands.unavailable.callFeature",
      isAvailable: () => isInCall(),
      execute: () => runCallCommand(id),
    }),
  ),

  // —— Developer ——
  {
    id: "developer.openDevTools",
    labelKey: "commands.developer.openDevTools.label",
    category: "developer",
    defaultBindings: {
      default: chord("F12"),
      mac: chord("KeyI", { ctrlOrMeta: true, shift: true }),
    },
    contexts: ["developer", "global"],
    customizable: false,
    paletteVisible: true,
    keywords: ["devtools", "inspect"],
    requiresDeveloperMode: true,
    handledByElectron: true,
    allowInInput: true,
    execute: async () => {
      await window.orrbit?.developer?.toggleDevTools();
    },
  },
  {
    id: "developer.reload",
    labelKey: "commands.developer.reload.label",
    category: "developer",
    defaultBindings: mod("KeyR"),
    contexts: ["developer", "global"],
    customizable: false,
    paletteVisible: true,
    requiresDeveloperMode: true,
    handledByElectron: true,
    allowInInput: true,
    execute: async () => {
      await window.orrbit?.developer?.reload();
    },
  },
  {
    id: "developer.forceReload",
    labelKey: "commands.developer.forceReload.label",
    category: "developer",
    defaultBindings: mod("KeyR", { shift: true }),
    contexts: ["developer", "global"],
    customizable: false,
    paletteVisible: true,
    requiresDeveloperMode: true,
    handledByElectron: true,
    allowInInput: true,
    execute: async () => {
      await window.orrbit?.developer?.reload();
    },
  },
  {
    id: "developer.connectionDiagnostics",
    labelKey: "commands.developer.connectionDiagnostics.label",
    category: "developer",
    defaultBindings: none(),
    contexts: ["developer", "global"],
    customizable: true,
    paletteVisible: true,
    requiresDeveloperMode: true,
    execute: () => useUiStore.getState().openSettings("management.diagnostics"),
  },
  {
    id: "developer.updateDiagnostics",
    labelKey: "commands.developer.updateDiagnostics.label",
    category: "developer",
    defaultBindings: none(),
    contexts: ["developer", "global"],
    customizable: true,
    paletteVisible: true,
    requiresDeveloperMode: true,
    execute: () => useUiStore.getState().openSettings("management.updates"),
  },
  {
    id: "developer.appDiagnostics",
    labelKey: "commands.developer.appDiagnostics.label",
    category: "developer",
    defaultBindings: none(),
    contexts: ["developer", "global"],
    customizable: true,
    paletteVisible: true,
    requiresDeveloperMode: true,
    execute: () => useUiStore.getState().openSettings("management.diagnostics"),
  },

  // —— Settings pages (palette search) ——
  ...SETTINGS_NAV.filter((item) => !(item.desktopOnly && isWebClient)).map(
    (item): CommandDefinition => ({
      id: `settings.open.${item.id}`,
      labelKey: item.labelKey,
      category: "settings",
      defaultBindings: none(),
      contexts: ["global"],
      customizable: false,
      paletteVisible: true,
      keywords: item.keywords,
      featureFlag: item.featureFlag,
      execute: () => useUiStore.getState().openSettings(item.id),
    }),
  ),
];

async function switchChannel(delta: number, unreadOnly = false): Promise<void> {
  const { channels, activeChannelId, selectChannel } = useChatStore.getState();
  if (channels.length === 0) return;
  const list = unreadOnly
    ? channels.filter((c) => (c as { unreadCount?: number }).unreadCount)
    : channels;
  const pool = list.length > 0 ? list : channels;
  const index = pool.findIndex((c) => c.id === activeChannelId);
  const next = pool[(index + delta + pool.length) % pool.length];
  if (!next) return;
  await selectChannel(next.id);
  useUiStore.getState().selectChannel(next.id);
}

let registered = false;

export function ensureAppCommandsRegistered(): void {
  if (registered) return;
  // A hot reload re-evaluates this module while the registry keeps the previous
  // definitions; replace them instead of failing on duplicate ids.
  if (import.meta.hot) for (const definition of definitions) unregisterCommand(definition.id);
  registerCommands(definitions);
  registered = true;
}

export function listRegisteredCommandIds(): string[] {
  return definitions.map((d) => d.id);
}
