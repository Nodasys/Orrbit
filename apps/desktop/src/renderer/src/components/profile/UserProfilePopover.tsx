import type { CompactProfileDTO, DisplayPresenceStatus } from "@orrbit/shared";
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
import { profileDisplayName } from "./profile-display.js";

const PANEL_WIDTH = 360;

function ProfileBadges({ profile }: { profile: CompactProfileDTO }) {
  const { t } = useTranslation();
  if (profile.badges.length === 0 && profile.roles.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1">
      {profile.badges.map((badge) => (
        <span
          key={badge.id}
          className="rounded-md bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium text-brand"
        >
          {t(badge.labelKey, { defaultValue: badge.id })}
        </span>
      ))}
      {profile.roles.map((role) => (
        <span
          key={role.id}
          title={role.description ?? undefined}
          className="rounded-md px-1.5 py-0.5 text-[10px] font-medium capitalize text-content"
          style={{
            backgroundColor: role.color ? `${role.color}22` : "rgb(var(--bg-hover))",
            color: role.color ?? undefined,
          }}
        >
          {role.name}
        </span>
      ))}
    </div>
  );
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
  const openFull = useUserProfileStore((s) => s.openFullProfile);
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
  }, [anchor, fullOpen, compact, loading]); // remeasure when card content/height changes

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
        className="pointer-events-auto absolute overflow-visible rounded-2xl border border-border bg-bg-panel shadow-2xl"
      >
        {loading && !compact ? (
          <div className="flex items-center justify-center p-10">
            <Spinner className="h-5 w-5" />
          </div>
        ) : error && !compact ? (
          <p className="p-4 text-sm text-danger">{error}</p>
        ) : compact ? (
          <>
            <div className="overflow-hidden rounded-t-2xl">
              <ProfileBanner banner={compact.banner} heightClass="h-24" />
            </div>
            <div className="relative px-4 pb-4">
              <div className="-mt-10 mb-3">
                {compact.availableActions.includes("VIEW_FULL_PROFILE") ? (
                  <button
                    type="button"
                    onClick={() => openFull(compact.id)}
                    className="rounded-lg outline-none ring-offset-2 ring-offset-bg-panel transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-brand"
                    aria-label={t("profile.viewFull")}
                    title={t("profile.viewFull")}
                  >
                    <Avatar
                      name={profileDisplayName(compact)}
                      avatarUrl={compact.avatarUrl}
                      size={72}
                      status={(compact.presence as DisplayPresenceStatus) ?? undefined}
                      className="ring-[5px] ring-bg-panel"
                    />
                  </button>
                ) : (
                  <Avatar
                    name={profileDisplayName(compact)}
                    avatarUrl={compact.avatarUrl}
                    size={72}
                    status={(compact.presence as DisplayPresenceStatus) ?? undefined}
                    className="ring-[5px] ring-bg-panel"
                  />
                )}
              </div>

              <div className="min-w-0">
                <p className="truncate text-lg font-semibold leading-tight text-content">
                  {profileDisplayName(compact)}
                </p>
                {compact.personalNickname && (
                  <p className="mt-0.5 truncate text-xs text-content-muted">
                    {compact.workspaceDisplayName || compact.displayName}
                  </p>
                )}
                {compact.username && (
                  <p className="truncate text-xs text-content-faint">@{compact.username}</p>
                )}
              </div>

              {compact.presence && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-bg-raised px-2 py-0.5 text-[11px] text-content-muted">
                  <PresenceDot status={compact.presence as DisplayPresenceStatus} size={7} />
                  {t(presenceLabelKey(compact.presence as DisplayPresenceStatus))}
                </div>
              )}

              {compact.customStatus && (
                <p className="mt-2 rounded-md bg-bg-raised/80 px-2 py-1.5 text-xs text-content-muted">
                  {compact.customStatus.emoji ? `${compact.customStatus.emoji} ` : ""}
                  {compact.customStatus.text}
                </p>
              )}

              {compact.biographyPreview && (
                <section className="mt-3">
                  <h3 className="text-[10px] font-semibold uppercase tracking-wide text-content-faint">
                    {t("profile.about")}
                  </h3>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-content-muted">
                    {compact.biographyPreview}
                  </p>
                </section>
              )}

              <ProfileBadges profile={compact} />

              <div className="mt-3 space-y-0.5 text-[11px] text-content-faint">
                {compact.mutualWorkspaceCount > 0 && !compact.isSelf && (
                  <p>
                    {t("profile.mutualWorkspaces", {
                      count: compact.mutualWorkspaceCount,
                    })}
                  </p>
                )}
                {compact.joinedWorkspaceAt && (
                  <p>
                    {t("profile.memberSinceWorkspace", {
                      date: new Date(compact.joinedWorkspaceAt).toLocaleDateString(i18n.language, {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      }),
                    })}
                  </p>
                )}
              </div>

              <div className="mt-4 space-y-2 border-t border-border-subtle pt-3">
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
