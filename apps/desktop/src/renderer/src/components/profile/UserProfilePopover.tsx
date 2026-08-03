import type { DisplayPresenceStatus } from "@orrbit/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { PresenceDot, presenceLabelKey } from "../presence/PresenceDot.js";
import { Avatar } from "../ui/Avatar.js";
import { Spinner } from "../ui/Spinner.js";
import { FullProfileModal } from "./FullProfileModal.js";
import { ProfileMoreMenu, ProfilePrimaryActions } from "./ProfileActions.js";
import { ProfileBanner } from "./ProfileBanner.js";

const PANEL_WIDTH = 320;

function displayName(profile: {
  personalNickname: string | null;
  workspaceDisplayName: string | null;
  displayName: string;
}): string {
  return profile.personalNickname || profile.workspaceDisplayName || profile.displayName;
}

export function UserProfilePopover() {
  const { t, i18n } = useTranslation();
  const userId = useUserProfileStore((s) => s.userId);
  const anchor = useUserProfileStore((s) => s.anchor);
  const compact = useUserProfileStore((s) => s.compact);
  const loading = useUserProfileStore((s) => s.loading);
  const error = useUserProfileStore((s) => s.error);
  const fullOpen = useUserProfileStore((s) => s.fullOpen);
  const closeProfile = useUserProfileStore((s) => s.closeProfile);
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!anchor || !panelRef.current || fullOpen) return;
    const panel = panelRef.current.getBoundingClientRect();
    const margin = 8;
    let left = anchor.x;
    let top = anchor.y;
    if (left + panel.width > window.innerWidth - margin) {
      left = window.innerWidth - panel.width - margin;
    }
    if (left < margin) left = margin;
    if (top + panel.height > window.innerHeight - margin) {
      top = Math.max(margin, anchor.y - panel.height - 8);
    }
    if (top < margin) top = margin;
    setPosition({ left, top });
  }, [anchor, fullOpen]);

  useEffect(() => {
    if (!userId || fullOpen) return;
    return pushDismissHandler(() => {
      closeProfile();
      return true;
    });
  }, [userId, fullOpen, closeProfile]);

  useEffect(() => {
    if (!userId || fullOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      closeProfile();
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [userId, fullOpen, closeProfile]);

  if (fullOpen) return <FullProfileModal />;
  if (!userId || !anchor) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]">
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t("profile.title")}
        aria-modal="true"
        style={{ left: position.left, top: position.top, width: PANEL_WIDTH }}
        className="pointer-events-auto absolute overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl"
      >
        {loading && !compact ? (
          <div className="flex items-center justify-center p-8">
            <Spinner className="h-5 w-5" />
          </div>
        ) : error && !compact ? (
          <p className="p-4 text-sm text-danger">{error}</p>
        ) : compact ? (
          <>
            <ProfileBanner banner={compact.banner} heightClass="h-16" />
            <div className="relative px-4 pb-4 pt-0">
              <div className="-mt-8 mb-2">
                <Avatar
                  name={displayName(compact)}
                  avatarUrl={compact.avatarUrl}
                  size={64}
                  status={(compact.presence as DisplayPresenceStatus) ?? undefined}
                  className="ring-4 ring-bg-panel"
                />
              </div>
              <p className="truncate text-base font-semibold text-content">
                {displayName(compact)}
              </p>
              {compact.personalNickname && (
                <p className="truncate text-xs text-content-muted">
                  {compact.workspaceDisplayName || compact.displayName}
                </p>
              )}
              {compact.username && (
                <p className="truncate text-xs text-content-faint">@{compact.username}</p>
              )}
              {compact.presence && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-content-faint">
                  <PresenceDot status={compact.presence as DisplayPresenceStatus} size={7} />
                  {t(presenceLabelKey(compact.presence as DisplayPresenceStatus))}
                </div>
              )}
              {compact.customStatus && (
                <p className="mt-1 text-xs text-content-muted">
                  {compact.customStatus.emoji ? `${compact.customStatus.emoji} ` : ""}
                  {compact.customStatus.text}
                </p>
              )}
              {compact.biographyPreview && (
                <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-content-muted">
                  {compact.biographyPreview}
                </p>
              )}

              {(compact.badges.length > 0 || compact.roles.length > 0) && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {compact.badges.map((badge) => (
                    <span
                      key={badge.id}
                      className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium text-brand"
                    >
                      {t(badge.labelKey, { defaultValue: badge.id })}
                    </span>
                  ))}
                  {compact.roles.map((role) => (
                    <span
                      key={role.id}
                      title={role.description ?? undefined}
                      className="rounded px-1.5 py-0.5 text-[10px] font-medium capitalize text-content"
                      style={{
                        backgroundColor: role.color ? `${role.color}22` : "rgb(var(--bg-hover))",
                        color: role.color ?? undefined,
                      }}
                    >
                      {role.name}
                    </span>
                  ))}
                </div>
              )}

              {compact.mutualWorkspaceCount > 0 && !compact.isSelf && (
                <p className="mt-2 text-[11px] text-content-faint">
                  {t("profile.mutualWorkspaces", {
                    count: compact.mutualWorkspaceCount,
                    defaultValue: "{{count}} workspaces in common",
                  })}
                </p>
              )}

              {compact.joinedWorkspaceAt && (
                <p className="mt-1 text-[11px] text-content-faint">
                  {t("profile.memberSinceWorkspace", {
                    date: new Date(compact.joinedWorkspaceAt).toLocaleDateString(i18n.language, {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    }),
                    defaultValue: "Member since {{date}}",
                  })}
                </p>
              )}

              {/* Email never shown on compact card for others — only self via full/settings */}
              {compact.isSelf && compact.email && (
                <p className="mt-1 truncate text-[11px] text-content-faint">{compact.email}</p>
              )}

              <div className="mt-3 space-y-1 border-t border-border-subtle pt-3">
                <ProfilePrimaryActions profile={compact} compact />
                {!compact.isSelf && <ProfileMoreMenu profile={compact} />}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
