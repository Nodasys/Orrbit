import type { DisplayPresenceStatus } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";

const statusColor: Record<DisplayPresenceStatus, string> = {
  online: "bg-success",
  away: "bg-yellow-500",
  do_not_disturb: "bg-danger",
  offline: "bg-content-faint",
};

interface PresenceDotProps {
  status: DisplayPresenceStatus;
  size?: number;
  className?: string;
  borderClassName?: string;
  title?: string;
}

export function PresenceDot({
  status,
  size = 8,
  className,
  borderClassName = "border-bg-panel",
  title,
}: PresenceDotProps) {
  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      className={cn(
        "inline-block shrink-0 rounded-full border-2",
        statusColor[status],
        borderClassName,
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}

export function presenceLabelKey(status: DisplayPresenceStatus): string {
  return `presence.${status}`;
}
