import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DisplayPresenceStatus } from "@orrbit/shared";
import { useAuthStore } from "../../store/auth.js";
import { useChatStore } from "../../store/chat.js";
import { useUiStore } from "../../store/ui.js";
import { Avatar } from "../ui/Avatar.js";
import { PresenceDot, presenceLabelKey } from "./PresenceDot.js";
import { StatusSelector } from "./StatusSelector.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { buildPersonalContextMenu } from "../../lib/contextMenus.js";
import { useWorkspaceProfileName } from "../layout/LayoutOverlays.js";
import { usePresenceStore } from "../../store/presence.js";

export function UserStatusMenu() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const menuOpen = useUiStore((s) => s.userMenuOpen);
  const setMenuOpen = useUiStore((s) => s.setUserMenuOpen);
  const displayName = useWorkspaceProfileName();
  const liveEffectiveStatus = useChatStore((s) =>
    user ? s.presence[user.id] : undefined,
  );
  const manualStatus = usePresenceStore((s) => s.manualStatus);
  const loading = !usePresenceStore((s) => s.loaded);
  const saving = usePresenceStore((s) => s.saving);
  const loadPresence = usePresenceStore((s) => s.load);
  const changeStatus = usePresenceStore((s) => s.setStatus);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);

  useEffect(() => {
    if (user) void loadPresence();
  }, [user, loadPresence]);

  if (!user) return null;

  const displayStatus: DisplayPresenceStatus = liveEffectiveStatus ?? "offline";

  const selectStatus = async (next: typeof manualStatus) => {
    if (saving || loading) return;
    setStatusMenuOpen(false);
    await changeStatus(next);
  };

  const statusLabel =
    manualStatus === "invisible"
      ? t("presence.invisible")
      : t(presenceLabelKey(displayStatus));

  return (
    <div className="relative border-t border-border bg-bg-panel px-2 py-2">
      {menuOpen && (
        <div className="absolute bottom-full left-2 right-2 mb-2 rounded-md border border-border bg-bg-panel p-1 shadow-xl">
          <button
            type="button"
            onClick={() => setStatusMenuOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
            aria-expanded={statusMenuOpen}
            aria-haspopup="menu"
          >
            <span className="flex items-center gap-2">
              <PresenceDot status={displayStatus} size={8} title={statusLabel} />
              {t("presence.setStatus")}
            </span>
            <span className="text-[10px] text-content-faint">
              {loading ? "…" : statusLabel}
            </span>
          </button>
          {statusMenuOpen && (
            <div className="mt-1 border-t border-border pt-1">
              <StatusSelector
                value={manualStatus}
                onChange={(next) => void selectStatus(next)}
              />
            </div>
          )}
          <div className="my-1 border-t border-border" />
          <button
            onClick={() => {
              useUiStore.getState().openSettings();
              setMenuOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
          >
            {t("contextMenus.userSettings")}
          </button>
          <button
            onClick={() => void logout()}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-danger hover:bg-danger/10"
          >
            {t("userMenu.logout")}
          </button>
        </div>
      )}

      <button
        onClick={() => setMenuOpen(!menuOpen)}
        onContextMenu={(event) => openContextMenu(event, buildPersonalContextMenu())}
        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-bg-hover"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        <Avatar
          name={displayName}
          avatarUrl={user.avatarUrl}
          size={32}
          status={loading ? undefined : displayStatus}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-content">{displayName}</div>
          <div className="flex items-center gap-1.5 truncate text-xs text-content-faint">
            {!loading && (
              <PresenceDot
                status={displayStatus}
                size={7}
                borderClassName="border-bg-panel"
                title={statusLabel}
              />
            )}
            <span>{loading ? "…" : statusLabel}</span>
          </div>
        </div>
      </button>
    </div>
  );
}
