import type { DisplayPresenceStatus } from "@orrbit/shared";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { LinkedAccountChips, ListeningCard } from "../connections/ProfileActivity.js";
import { PresenceDot, presenceLabelKey } from "../presence/PresenceDot.js";
import { Avatar } from "../ui/Avatar.js";
import { Spinner } from "../ui/Spinner.js";
import { FullProfileModal } from "./FullProfileModal.js";
import { ProfileBadges, ProfileMoreMenu, ProfilePrimaryActions } from "./ProfileActions.js";
import { ProfileBanner } from "./ProfileBanner.js";
import { profileDisplayName } from "./profile-display.js";

const PANEL_WIDTH = 320;

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-content-faint">
        {label}
      </h3>
      <div className="mt-1 text-[13px] leading-relaxed text-content-muted">{children}</div>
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
    const rect = anchor.rect;
    // A trigger near the right edge (members panel) gets the card beside it, not over it.
    if (rect && rect.left + panel.width > window.innerWidth - margin) {
      left = Math.max(margin, rect.left - panel.width - 12);
      top = Math.min(rect.top, window.innerHeight - panel.height - margin);
    }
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

  const avatar = compact ? (
    <Avatar
      name={profileDisplayName(compact)}
      avatarUrl={compact.avatarUrl}
      size={80}
      status={(compact.presence as DisplayPresenceStatus) ?? undefined}
      className="ring-[6px] ring-bg-panel"
    />
  ) : null;
  const memberSince = compact?.joinedWorkspaceAt
    ? new Date(compact.joinedWorkspaceAt).toLocaleDateString(i18n.language, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const showMutual = Boolean(compact && compact.mutualWorkspaceCount > 0 && !compact.isSelf);
  const hasDetails = Boolean(
    compact &&
      (compact.biographyPreview ||
        compact.badges.length > 0 ||
        compact.roles.length > 0 ||
        compact.linkedAccounts.length > 0 ||
        memberSince ||
        showMutual),
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]">
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t("profile.title")}
        aria-modal="true"
        style={{ left: position.left, top: position.top, width: PANEL_WIDTH }}
        className="pointer-events-auto absolute overflow-visible rounded-2xl border border-border-subtle bg-bg-panel shadow-[0_16px_48px_rgba(0,0,0,0.35)]"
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
              <ProfileBanner banner={compact.banner} heightClass="h-[84px]" />
            </div>
            <div className="relative px-4 pb-4">
              <div className="-mt-11 flex items-end justify-between">
                {compact.availableActions.includes("VIEW_FULL_PROFILE") ? (
                  <button
                    type="button"
                    onClick={() => openFull(compact.id)}
                    className="rounded-full outline-none transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-brand"
                    aria-label={t("profile.viewFull")}
                    title={t("profile.viewFull")}
                  >
                    {avatar}
                  </button>
                ) : (
                  avatar
                )}
                {!compact.isSelf && <ProfileMoreMenu profile={compact} />}
              </div>

              <div className="mt-2.5 min-w-0">
                <p className="truncate text-lg font-semibold leading-tight text-content">
                  {profileDisplayName(compact)}
                </p>
                <p className="mt-0.5 flex min-w-0 items-center gap-2.5 text-[13px] text-content-muted">
                  {compact.username && <span className="truncate">@{compact.username}</span>}
                  {compact.presence && (
                    <span className="inline-flex shrink-0 items-center gap-1">
                      <PresenceDot status={compact.presence as DisplayPresenceStatus} size={7} />
                      {t(presenceLabelKey(compact.presence as DisplayPresenceStatus))}
                    </span>
                  )}
                </p>
                {compact.personalNickname && (
                  <p className="mt-0.5 truncate text-xs text-content-faint">
                    {compact.workspaceDisplayName || compact.displayName}
                  </p>
                )}
              </div>

              {compact.customStatus && (
                <p className="mt-3 rounded-xl rounded-tl-sm bg-bg-raised px-3 py-2 text-[13px] text-content">
                  {compact.customStatus.emoji ? `${compact.customStatus.emoji} ` : ""}
                  {compact.customStatus.text}
                </p>
              )}

              <div className="mt-3 empty:hidden">
                <ListeningCard listening={compact.listening} userId={compact.id} />
              </div>

              {hasDetails && (
                <div className="mt-3 space-y-3 rounded-xl border border-border-subtle bg-bg-raised/60 p-3">
                  {compact.biographyPreview && (
                    <InfoRow label={t("profile.about")}>
                      <p className="line-clamp-3">{compact.biographyPreview}</p>
                    </InfoRow>
                  )}
                  {(compact.badges.length > 0 || compact.roles.length > 0) && (
                    <ProfileBadges profile={compact} />
                  )}
                  {compact.linkedAccounts.length > 0 && (
                    <InfoRow label={t("connections.onProfile")}>
                      <LinkedAccountChips accounts={compact.linkedAccounts} />
                    </InfoRow>
                  )}
                  {(memberSince || showMutual) && (
                    <div className="flex gap-6">
                      {memberSince && (
                        <InfoRow label={t("profile.memberSinceLabel")}>{memberSince}</InfoRow>
                      )}
                      {showMutual && (
                        <InfoRow label={t("profile.mutualWorkspacesTitle")}>
                          {compact.mutualWorkspaceCount}
                        </InfoRow>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-3">
                <ProfilePrimaryActions profile={compact} compact />
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
