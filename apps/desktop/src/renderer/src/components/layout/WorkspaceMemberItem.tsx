import { useTranslation } from "react-i18next";
import type { WorkspaceMemberDTO } from "@orrbit/shared";
import { resolveWorkspaceMemberName } from "@orrbit/shared";
import { Avatar } from "../ui/Avatar.js";
import { cn } from "../../lib/cn.js";
import { presenceLabelKey } from "../presence/PresenceDot.js";

interface WorkspaceMemberItemProps {
  member: WorkspaceMemberDTO;
  className?: string;
  onContextMenu?: (event: React.MouseEvent) => void;
}

export function WorkspaceMemberItem({
  member,
  className,
  onContextMenu,
}: WorkspaceMemberItemProps) {
  const { t } = useTranslation();
  const name = resolveWorkspaceMemberName(member);

  return (
    <div
      onContextMenu={onContextMenu}
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-bg-hover",
        className,
      )}
    >
      <Avatar
        name={name}
        avatarUrl={member.user.avatarUrl}
        size={28}
        status={member.presenceStatus}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[11px] font-medium text-content">{name}</p>
          {member.role !== "member" && (
            <span className="shrink-0 rounded border border-border px-1 py-0.5 text-[9px] capitalize text-content-faint">
              {member.role}
            </span>
          )}
        </div>
        <p className="truncate text-[10px] text-content-faint">
          {member.user.username ? `@${member.user.username}` : member.user.email}
          <span className="mx-1 text-content-faint/60">·</span>
          {t(presenceLabelKey(member.presenceStatus))}
        </p>
      </div>
    </div>
  );
}
