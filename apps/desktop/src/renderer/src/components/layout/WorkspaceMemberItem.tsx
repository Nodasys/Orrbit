import type { WorkspaceMemberDTO } from "@orrbit/shared";
import { resolveWorkspaceMemberName } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useAuthStore } from "../../store/auth.js";
import { useDmStore } from "../../store/dm.js";
import { useListening } from "../../store/listening.js";
import { useDisplayPresence } from "../../store/presence.js";
import { profileAnchorFromEvent, useUserProfileStore } from "../../store/userProfile.js";
import { ListeningLine } from "../connections/ProfileActivity.js";
import { presenceLabelKey } from "../presence/PresenceDot.js";
import { Avatar } from "../ui/Avatar.js";
import { Icon } from "../ui/Icons.js";

interface WorkspaceMemberItemProps {
  member: WorkspaceMemberDTO;
  className?: string;
  /** Offline members recede until hovered. */
  dimmed?: boolean;
  onContextMenu?: (event: React.MouseEvent) => void;
}

export function WorkspaceMemberItem({
  member,
  className,
  dimmed = false,
  onContextMenu,
}: WorkspaceMemberItemProps) {
  const { t } = useTranslation();
  const openProfile = useUserProfileStore((s) => s.openProfile);
  const isSelf = useAuthStore((s) => s.user?.id === member.user.id);
  const name = resolveWorkspaceMemberName(member);
  const status = useDisplayPresence(member.user.id, member.presenceStatus);
  // Only people who are around can be listening to something.
  const listening = useListening(status === "offline" ? null : member.user.id);
  const handle = member.user.username
    ? `@${member.user.username}`
    : member.user.email || t("members.emailHidden");

  return (
    <div
      className={cn(
        "group/member relative flex items-center rounded-lg transition-[background-color,opacity] duration-150 hover:bg-bg-hover focus-within:bg-bg-hover",
        dimmed && "opacity-60 hover:opacity-100 focus-within:opacity-100",
        className,
      )}
    >
      <button
        type="button"
        onClick={(event) => openProfile(member.user.id, profileAnchorFromEvent(event))}
        onContextMenu={onContextMenu}
        aria-label={`${name}, ${t(presenceLabelKey(status))}`}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none"
      >
        <Avatar name={name} avatarUrl={member.user.avatarUrl} size={32} status={status} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-[13px] font-medium leading-5 text-content">{name}</p>
            {isSelf && (
              <span className="shrink-0 text-[11px] text-content-faint">{t("members.you")}</span>
            )}
            {member.role !== "member" && (
              <span
                title={t(`members.role.${member.role}`)}
                className={cn(
                  "shrink-0 rounded-md px-1.5 text-[10px] font-semibold leading-4",
                  member.role === "owner"
                    ? "bg-brand/15 text-brand"
                    : "bg-bg-hover text-content-muted ring-1 ring-inset ring-border",
                )}
              >
                {t(`members.role.${member.role}`)}
              </span>
            )}
          </div>
          {listening ? (
            <ListeningLine listening={listening} className="leading-4" />
          ) : (
            <p className="truncate text-[11.5px] leading-4 text-content-faint">{handle}</p>
          )}
        </div>
      </button>
      {!isSelf && (
        <button
          type="button"
          onClick={() => void useDmStore.getState().resolveOrCreateDirect(member.user.id)}
          aria-label={t("members.sendMessage", { name })}
          title={t("members.sendMessage", { name })}
          className="mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-content-faint opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-bg-panel hover:text-content focus-visible:opacity-100 group-hover/member:opacity-100"
        >
          <Icon name="message" size={14} />
        </button>
      )}
    </div>
  );
}
