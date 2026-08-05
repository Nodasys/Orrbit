import type { DisplayPresenceStatus } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useDisplayPresence } from "../../store/presence.js";
import { PresenceDot, presenceLabelKey } from "./PresenceDot.js";

interface PresenceBadgeProps {
  userId: string | null | undefined;
  fallback?: DisplayPresenceStatus | null;
  size?: number;
  showLabel?: boolean;
  className?: string;
}

/** Canonical presence indicator — always resolve through the presence store. */
export function PresenceBadge({
  userId,
  fallback = "offline",
  size = 8,
  showLabel = false,
  className,
}: PresenceBadgeProps) {
  const { t } = useTranslation();
  const status = useDisplayPresence(userId, fallback ?? "offline");
  const label = t(presenceLabelKey(status));
  return (
    <span className={className} title={label}>
      <PresenceDot status={status} size={size} title={label} />
      {showLabel ? <span className="ml-1 text-[10px] text-content-faint">{label}</span> : null}
    </span>
  );
}
