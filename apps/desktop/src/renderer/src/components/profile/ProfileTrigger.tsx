import type { ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { profileAnchorFromEvent, useUserProfileStore } from "../../store/userProfile.js";

interface ProfileTriggerProps {
  userId: string | null | undefined;
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
}

/** Clickable identity that opens the canonical user profile popover. */
export function ProfileTrigger({
  userId,
  className,
  children,
  "aria-label": ariaLabel,
}: ProfileTriggerProps) {
  const openProfile = useUserProfileStore((s) => s.openProfile);

  if (!userId) {
    return <span className={className}>{children}</span>;
  }

  const open = (target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    openProfile(userId, { x: rect.left, y: rect.bottom + 4 });
  };

  return (
    <button
      type="button"
      className={cn(
        "rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
        className,
      )}
      aria-label={ariaLabel}
      onClick={(event) => {
        event.stopPropagation();
        openProfile(userId, profileAnchorFromEvent(event));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          open(event.currentTarget);
        }
      }}
    >
      {children}
    </button>
  );
}
