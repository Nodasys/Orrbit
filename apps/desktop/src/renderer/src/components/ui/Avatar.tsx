import { cn, colorFromString, initials } from "../../lib/cn.js";
import type { PresenceStatus } from "@orrbit/shared";

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: number;
  status?: PresenceStatus;
  className?: string;
}

const statusColor: Record<PresenceStatus, string> = {
  online: "bg-success",
  away: "bg-yellow-500",
  offline: "bg-content-faint",
};

export function Avatar({ name, avatarUrl, size = 36, status, className }: AvatarProps) {
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className="h-full w-full rounded-md object-cover"
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center rounded-md font-semibold text-white"
          style={{ backgroundColor: colorFromString(name), fontSize: size * 0.4 }}
        >
          {initials(name)}
        </div>
      )}
      {status && (
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-bg-panel",
            statusColor[status],
          )}
          style={{ width: size * 0.32, height: size * 0.32 }}
        />
      )}
    </div>
  );
}
