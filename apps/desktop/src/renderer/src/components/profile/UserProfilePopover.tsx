import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { roleAtLeast, resolveWorkspaceMemberName } from "@orrbit/shared";
import { useAuthStore } from "../../store/auth.js";
import { useChatStore } from "../../store/chat.js";
import { useDmStore } from "../../store/dm.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { Avatar } from "../ui/Avatar.js";
import { PresenceDot, presenceLabelKey } from "../presence/PresenceDot.js";
import { Button } from "../ui/Button.js";

const PANEL_WIDTH = 288;

export function UserProfilePopover() {
  const { t } = useTranslation();
  const userId = useUserProfileStore((s) => s.userId);
  const anchor = useUserProfileStore((s) => s.anchor);
  const closeProfile = useUserProfileStore((s) => s.closeProfile);
  const currentUser = useAuthStore((s) => s.user);
  const workspace = useChatStore((s) =>
    s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const member = useChatStore((s) =>
    userId ? s.workspaceMembers.find((item) => item.user.id === userId) ?? null : null,
  );
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!anchor || !panelRef.current) return;
    const panel = panelRef.current.getBoundingClientRect();
    const margin = 8;
    let left = anchor.x;
    let top = anchor.y;
    if (left + panel.width > window.innerWidth - margin) {
      left = window.innerWidth - panel.width - margin;
    }
    if (left < margin) left = margin;
    if (top + panel.height > window.innerHeight - margin) {
      top = anchor.y - panel.height - 8;
    }
    if (top < margin) top = margin;
    setPosition({ left, top });
  }, [anchor, userId, member]);

  useEffect(() => {
    if (!userId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeProfile();
    };
    const onMouseDown = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      closeProfile();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [userId, closeProfile]);

  if (!userId || !anchor || !member) return null;

  const name = resolveWorkspaceMemberName(member);
  const isSelf = currentUser?.id === member.user.id;
  const isAdmin = workspace ? roleAtLeast(workspace.role, "admin") : false;
  const showEmail = isSelf || isAdmin;
  const joinedAt = new Date(member.createdAt).toLocaleDateString();

  const copyUsername = async () => {
    const value = member.user.username ?? member.user.email;
    await navigator.clipboard.writeText(value);
  };

  const sendDirectMessage = async () => {
    if (isSelf) return;
    closeProfile();
    await useDmStore.getState().resolveOrCreateDirect(member.user.id);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]">
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t("profile.title")}
        style={{ left: position.left, top: position.top, width: PANEL_WIDTH }}
        className="pointer-events-auto absolute rounded-lg border border-border bg-bg-panel p-4 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <Avatar
            name={name}
            avatarUrl={member.user.avatarUrl}
            size={48}
            status={member.presenceStatus}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-content">{name}</p>
            {member.user.displayName && member.workspaceDisplayName && (
              <p className="truncate text-xs text-content-muted">{member.user.displayName}</p>
            )}
            {member.user.username && (
              <p className="truncate text-xs text-content-faint">@{member.user.username}</p>
            )}
            <div className="mt-1 flex items-center gap-1.5 text-xs text-content-faint">
              <PresenceDot status={member.presenceStatus} size={7} />
              {t(presenceLabelKey(member.presenceStatus))}
            </div>
          </div>
        </div>

        <dl className="mt-3 space-y-1.5 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-content-faint">{t("profile.role")}</dt>
            <dd className="capitalize text-content-muted">{member.role}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-content-faint">{t("profile.joinedWorkspace")}</dt>
            <dd className="text-content-muted">{joinedAt}</dd>
          </div>
          {showEmail && (
            <div className="flex justify-between gap-2">
              <dt className="text-content-faint">{t("profile.email")}</dt>
              <dd className="truncate text-content-muted">{member.user.email}</dd>
            </div>
          )}
        </dl>

        <div className="mt-4 flex flex-col gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            disabled={isSelf}
            title={isSelf ? t("profile.sendMessageUnavailable") : undefined}
            onClick={() => void sendDirectMessage()}
          >
            {t("profile.sendMessage")}
          </Button>
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => void copyUsername()}>
            {t("profile.copyUsername")}
          </Button>
        </div>
      </div>
    </div>
  );
}
