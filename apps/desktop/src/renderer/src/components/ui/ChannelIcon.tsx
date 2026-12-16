import type { ChannelKind, ChannelType } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { Icon } from "./Icons.js";

interface ChannelIconProps {
  kind: ChannelKind | string;
  type?: ChannelType | string;
  size?: number;
  className?: string;
}

export function ChannelIcon({ kind, type, size = 16, className }: ChannelIconProps) {
  const isPrivate = type === "private";

  if (kind === "VOICE") {
    return (
      <span
        className={cn("inline-flex items-center shrink-0 gap-0.5", className)}
        aria-hidden="true"
      >
        <Icon name="volume" size={size} />
        {isPrivate && (
          <Icon name="lock" size={Math.max(10, size - 4)} className="text-content-faint" />
        )}
      </span>
    );
  }

  if (kind === "STAGE") {
    return (
      <span
        className={cn("inline-flex items-center shrink-0 gap-0.5", className)}
        aria-hidden="true"
      >
        <Icon name="activity" size={size} />
        {isPrivate && (
          <Icon name="lock" size={Math.max(10, size - 4)} className="text-content-faint" />
        )}
      </span>
    );
  }

  return (
    <span className={cn("inline-flex items-center shrink-0", className)} aria-hidden="true">
      {isPrivate ? <Icon name="lock" size={size} /> : <Icon name="hash" size={size} />}
    </span>
  );
}
