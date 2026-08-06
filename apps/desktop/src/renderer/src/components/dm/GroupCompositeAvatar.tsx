import type { DmUserSummaryDTO } from "@orrbit/shared";
import { cn, colorFromString, initials } from "../../lib/cn.js";
import {
  dmConversationTitle,
  orderMemberPreviewsForComposite,
  userDisplayName,
} from "../../lib/dm-group-helpers.js";
import { Avatar } from "../ui/Avatar.js";

interface GroupCompositeAvatarProps {
  name: string;
  iconUrl?: string | null;
  memberPreviews?: DmUserSummaryDTO[];
  excludeUserId?: string | null;
  size?: number;
  className?: string;
}

function CompositeTile({ user, className }: { user: DmUserSummaryDTO; className?: string }) {
  const label = userDisplayName(user);
  return (
    <div className={cn("absolute overflow-hidden", className)}>
      {user.avatarUrl ? (
        <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center font-semibold text-white"
          style={{ backgroundColor: colorFromString(label) }}
        >
          <span className="text-[8px]">{initials(label)}</span>
        </div>
      )}
    </div>
  );
}

export function GroupCompositeAvatar({
  name,
  iconUrl,
  memberPreviews = [],
  excludeUserId,
  size = 34,
  className,
}: GroupCompositeAvatarProps) {
  if (iconUrl) {
    return <Avatar name={name} avatarUrl={iconUrl} size={size} className={className} />;
  }

  const members = orderMemberPreviewsForComposite(memberPreviews, excludeUserId);
  if (members.length === 0) {
    return <Avatar name={name || "Group"} size={size} className={className} />;
  }
  if (members.length === 1) {
    return (
      <Avatar
        name={userDisplayName(members[0]) || name}
        avatarUrl={members[0]?.avatarUrl}
        size={size}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn("relative shrink-0 overflow-hidden rounded-md bg-bg-raised", className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {members.length === 2 ? (
        <>
          <CompositeTile
            user={members[0]!}
            className="left-0 top-0 h-full w-1/2 border-r border-bg-panel"
          />
          <CompositeTile user={members[1]!} className="right-0 top-0 h-full w-1/2" />
        </>
      ) : members.length === 3 ? (
        <>
          <CompositeTile
            user={members[0]!}
            className="left-0 top-0 h-1/2 w-full border-b border-bg-panel"
          />
          <CompositeTile
            user={members[1]!}
            className="bottom-0 left-0 h-1/2 w-1/2 border-r border-bg-panel"
          />
          <CompositeTile user={members[2]!} className="bottom-0 right-0 h-1/2 w-1/2" />
        </>
      ) : (
        <>
          <CompositeTile
            user={members[0]!}
            className="left-0 top-0 h-1/2 w-1/2 border-b border-r border-bg-panel"
          />
          <CompositeTile
            user={members[1]!}
            className="right-0 top-0 h-1/2 w-1/2 border-b border-bg-panel"
          />
          <CompositeTile
            user={members[2]!}
            className="bottom-0 left-0 h-1/2 w-1/2 border-r border-bg-panel"
          />
          <CompositeTile user={members[3]!} className="bottom-0 right-0 h-1/2 w-1/2" />
        </>
      )}
    </div>
  );
}

export function groupAvatarLabel(
  conversation: {
    name: string | null;
    type: string;
    memberPreviews: DmUserSummaryDTO[];
    peer: DmUserSummaryDTO | null;
  } | null,
): string {
  return dmConversationTitle(conversation as Parameters<typeof dmConversationTitle>[0]);
}
