import type { DisplayPresenceStatus, ManualPresenceStatus, PresenceStatus } from "@orrbit/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn.js";
import { socketManager } from "../lib/socket.js";
import { useAuthStore } from "../store/auth.js";
import { useUiStore } from "../store/ui.js";
import { Avatar } from "./ui/Avatar.js";

const statuses: { value: PresenceStatus; manual: ManualPresenceStatus; labelKey: string }[] = [
  { value: "online", manual: "online", labelKey: "userMenu.online" },
  { value: "away", manual: "away", labelKey: "userMenu.away" },
  { value: "offline", manual: "invisible", labelKey: "userMenu.invisible" },
];

const displayStatus: Record<PresenceStatus, DisplayPresenceStatus> = {
  online: "online",
  away: "away",
  offline: "offline",
};

export function UserStatusBar() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const [status, setStatus] = useState<PresenceStatus>("online");
  const [menuOpen, setMenuOpen] = useState(false);

  if (!user) return null;

  const changeStatus = (next: PresenceStatus, manual: ManualPresenceStatus) => {
    setStatus(next);
    socketManager.updatePresence(manual);
    setMenuOpen(false);
  };

  return (
    <div className="relative border-t border-border bg-bg-panel px-2 py-2">
      {menuOpen && (
        <div className="absolute bottom-full left-2 right-2 mb-2 rounded-md border border-border bg-bg-panel p-1 shadow-xl">
          {statuses.map((s) => (
            <button
              key={s.value}
              onClick={() => changeStatus(s.value, s.manual)}
              className={cn(
                "flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content",
                status === s.value && "text-content",
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  s.value === "online" && "bg-success",
                  s.value === "away" && "bg-yellow-500",
                  s.value === "offline" && "bg-content-faint",
                )}
              />
              {t(s.labelKey)}
            </button>
          ))}
          <div className="my-1 border-t border-border" />
          <button
            onClick={() => {
              useUiStore.getState().openSettings();
              setMenuOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
          >
            {t("userMenu.settings")}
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
        onClick={() => setMenuOpen((v) => !v)}
        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-bg-hover"
      >
        <Avatar
          name={user.displayName}
          avatarUrl={user.avatarUrl}
          size={32}
          status={displayStatus[status]}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-content">{user.displayName}</div>
          <div className="truncate text-xs capitalize text-content-faint">{status}</div>
        </div>
      </button>
    </div>
  );
}
