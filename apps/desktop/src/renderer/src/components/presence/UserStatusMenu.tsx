import type { DisplayPresenceStatus } from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PopoverAlign, PopoverSide } from "../../lib/anchored-popover.js";
import { buildPersonalContextMenu } from "../../lib/contextMenus.js";
import { useAuthStore } from "../../store/auth.js";
import { usePresenceStore, useSelfPresence } from "../../store/presence.js";
import { useUiStore } from "../../store/ui.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { useWorkspaceProfileName } from "../layout/LayoutOverlays.js";
import { AnchoredPopover } from "../ui/AnchoredPopover.js";
import { Avatar } from "../ui/Avatar.js";
import { PresenceDot, presenceLabelKey } from "./PresenceDot.js";
import { StatusSelector } from "./StatusSelector.js";

export interface UserStatusMenuProps {
  /** Preferred open direction. Dashboard (top) → bottom; sidebar (bottom) → top. */
  preferredSide?: PopoverSide;
  align?: PopoverAlign;
  className?: string;
  /** Hide the border-t chrome used in the sidebar footer. */
  bare?: boolean;
  /** "avatar" renders only the avatar (app rail); name and status move into the menu. */
  variant?: "full" | "avatar";
}

export function UserStatusMenu({
  preferredSide = "top",
  align = "start",
  className,
  bare = false,
  variant = "full",
}: UserStatusMenuProps) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const menuOpen = useUiStore((s) => s.userMenuOpen);
  const setMenuOpen = useUiStore((s) => s.setUserMenuOpen);
  const displayName = useWorkspaceProfileName();
  const { manualStatus, effectiveStatus, saving } = useSelfPresence();
  const loading = !usePresenceStore((s) => s.loaded);
  const loadPresence = usePresenceStore((s) => s.load);
  const changeStatus = usePresenceStore((s) => s.setStatus);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (user) void loadPresence();
  }, [user, loadPresence]);

  useEffect(() => {
    if (!menuOpen) setStatusMenuOpen(false);
  }, [menuOpen]);

  if (!user) return null;

  const displayStatus: DisplayPresenceStatus = effectiveStatus;

  const selectStatus = async (next: typeof manualStatus) => {
    if (saving || loading) return;
    setStatusMenuOpen(false);
    await changeStatus(next);
  };

  const statusLabel =
    manualStatus === "invisible" ? t("presence.invisible") : t(presenceLabelKey(displayStatus));

  const avatarOnly = variant === "avatar";

  return (
    <div
      className={className ?? (bare ? "" : "relative border-t border-border bg-bg-panel px-2 py-2")}
    >
      {avatarOnly ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen(!menuOpen)}
          onContextMenu={(event) => openContextMenu(event, buildPersonalContextMenu())}
          className="app-no-drag flex h-10 w-10 items-center justify-center rounded-full outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand/60"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={t("userMenu.open", { defaultValue: "Account menu" })}
          title={`${displayName} · ${statusLabel}`}
        >
          <Avatar
            name={displayName}
            avatarUrl={user.avatarUrl}
            size={34}
            status={loading ? undefined : displayStatus}
            className="[&_span]:border-bg-sidebar"
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen(!menuOpen)}
          onContextMenu={(event) => openContextMenu(event, buildPersonalContextMenu())}
          className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-bg-hover"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={t("userMenu.open", { defaultValue: "Account menu" })}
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
      )}

      <AnchoredPopover
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchorRef={triggerRef}
        preferredSide={preferredSide}
        align={align}
        className="min-w-[220px] p-1"
        aria-label={t("userMenu.open", { defaultValue: "Account menu" })}
      >
        {avatarOnly && (
          <div className="mb-1 flex items-center gap-2.5 border-b border-border px-2 pb-2.5 pt-1.5">
            <Avatar name={displayName} avatarUrl={user.avatarUrl} size={36} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-content">{displayName}</p>
              <p className="truncate text-xs text-content-faint">@{user.username}</p>
            </div>
          </div>
        )}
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
          <span className="text-[10px] text-content-faint">{loading ? "…" : statusLabel}</span>
        </button>
        {statusMenuOpen && (
          <div className="mt-1 border-t border-border pt-1">
            <StatusSelector value={manualStatus} onChange={(next) => void selectStatus(next)} />
          </div>
        )}
        <div className="my-1 border-t border-border" />
        <button
          type="button"
          onClick={() => {
            useUiStore.getState().openSettings();
            setMenuOpen(false);
          }}
          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("contextMenus.userSettings")}
        </button>
        <button
          type="button"
          onClick={() => {
            useUiStore.getState().openSettings("application.voiceVideo");
            setMenuOpen(false);
          }}
          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("settings.nav.voiceVideo", { defaultValue: "Voice and video" })}
        </button>
        <button
          type="button"
          onClick={() => void logout()}
          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-danger hover:bg-danger/10"
        >
          {t("userMenu.logout")}
        </button>
      </AnchoredPopover>
    </div>
  );
}
