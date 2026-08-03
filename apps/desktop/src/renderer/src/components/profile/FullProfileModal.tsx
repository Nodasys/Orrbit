import type { DisplayPresenceStatus } from "@orrbit/shared";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { useChatStore } from "../../store/chat.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { PresenceDot, presenceLabelKey } from "../presence/PresenceDot.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";
import { ProfileMoreMenu, ProfilePrimaryActions } from "./ProfileActions.js";
import { ProfileBanner } from "./ProfileBanner.js";

function displayName(profile: {
  personalNickname: string | null;
  workspaceDisplayName: string | null;
  displayName: string;
}): string {
  return profile.personalNickname || profile.workspaceDisplayName || profile.displayName;
}

export function FullProfileModal() {
  const { t, i18n } = useTranslation();
  const full = useUserProfileStore((s) => s.full);
  const loading = useUserProfileStore((s) => s.loading);
  const error = useUserProfileStore((s) => s.error);
  const closeFull = useUserProfileStore((s) => s.closeFullProfile);
  const closeProfile = useUserProfileStore((s) => s.closeProfile);
  const selectWorkspace = useChatStore((s) => s.selectWorkspace);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return pushDismissHandler(() => {
      closeFull();
      return true;
    });
  }, [closeFull]);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const onClose = () => {
    closeFull();
    closeProfile();
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center overflow-y-auto bg-overlay/50 p-4 pt-[8vh] backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("profile.fullTitle", { defaultValue: "Profile" })}
        tabIndex={-1}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl outline-none"
      >
        {loading && !full ? (
          <div className="flex justify-center p-12">
            <Spinner className="h-6 w-6" />
          </div>
        ) : error && !full ? (
          <div className="space-y-3 p-6">
            <p className="text-sm text-danger">{error}</p>
            <Button size="sm" variant="ghost" onClick={onClose}>
              {t("common.close")}
            </Button>
          </div>
        ) : full ? (
          <>
            <ProfileBanner banner={full.banner} heightClass="h-28" />
            <div className="relative px-5 pb-5">
              <div className="flex items-start justify-between">
                <div className="-mt-10">
                  <Avatar
                    name={displayName(full)}
                    avatarUrl={full.avatarUrl}
                    size={80}
                    status={(full.presence as DisplayPresenceStatus) ?? undefined}
                    className="ring-4 ring-bg-panel"
                  />
                </div>
                <Button size="sm" variant="ghost" className="mt-3" onClick={onClose}>
                  {t("common.close")}
                </Button>
              </div>

              <h2 className="mt-2 text-xl font-semibold text-content">{displayName(full)}</h2>
              {full.username && <p className="text-sm text-content-faint">@{full.username}</p>}
              {full.presence && (
                <div className="mt-1 flex items-center gap-1.5 text-sm text-content-muted">
                  <PresenceDot status={full.presence as DisplayPresenceStatus} size={8} />
                  {t(presenceLabelKey(full.presence as DisplayPresenceStatus))}
                </div>
              )}
              {full.customStatus && (
                <p className="mt-1 text-sm text-content-muted">
                  {full.customStatus.emoji ? `${full.customStatus.emoji} ` : ""}
                  {full.customStatus.text}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-1">
                {full.badges.map((badge) => (
                  <span
                    key={badge.id}
                    className="rounded bg-brand/15 px-2 py-0.5 text-[11px] font-medium text-brand"
                  >
                    {t(badge.labelKey, { defaultValue: badge.id })}
                  </span>
                ))}
                {full.roles.map((role) => (
                  <span
                    key={role.id}
                    className="rounded px-2 py-0.5 text-[11px] font-medium capitalize"
                    style={{
                      backgroundColor: role.color ? `${role.color}22` : undefined,
                      color: role.color ?? undefined,
                    }}
                  >
                    {role.name}
                  </span>
                ))}
              </div>

              <div className="mt-4 space-y-1">
                <ProfilePrimaryActions profile={full} />
                {!full.isSelf && <ProfileMoreMenu profile={full} />}
              </div>

              {full.biography && (
                <section className="mt-5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
                    {t("profile.about", { defaultValue: "About" })}
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-content-muted">
                    {full.biography}
                  </p>
                </section>
              )}

              {(full.websiteUrl || full.socialLinks.length > 0) && (
                <section className="mt-5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
                    {t("profile.links", { defaultValue: "Links" })}
                  </h3>
                  <ul className="mt-1 space-y-1">
                    {full.websiteUrl && (
                      <li>
                        <a
                          href={full.websiteUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-sm text-brand hover:underline"
                        >
                          {safeHost(full.websiteUrl)}
                        </a>
                      </li>
                    )}
                    {full.socialLinks.map((link) => (
                      <li key={link}>
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-sm text-brand hover:underline"
                        >
                          {safeHost(link)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {full.mutualWorkspaces.length > 0 && (
                <section className="mt-5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
                    {t("profile.mutualWorkspacesTitle", {
                      defaultValue: "Mutual workspaces",
                    })}
                  </h3>
                  <ul className="mt-2 space-y-1">
                    {full.mutualWorkspaces.map((ws) => (
                      <li key={ws.id}>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-content hover:bg-bg-hover"
                          onClick={() => {
                            void selectWorkspace(ws.id);
                            onClose();
                          }}
                        >
                          {ws.iconUrl ? (
                            <img src={ws.iconUrl} alt="" className="h-6 w-6 rounded" />
                          ) : (
                            <span className="flex h-6 w-6 items-center justify-center rounded bg-bg-raised text-[10px] font-bold">
                              {ws.name.slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          {ws.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {full.privateNote && (
                <section className="mt-5 rounded-md border border-border-subtle bg-bg-raised p-3">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
                    {t("profile.yourPrivateNote", { defaultValue: "Your private note" })}
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-content-muted">
                    {full.privateNote}
                  </p>
                </section>
              )}

              {(full.joinedWorkspaceAt ||
                full.memberSinceOrrbit ||
                full.lastActiveAt ||
                (full.isSelf && full.email)) && (
                <dl className="mt-5 divide-y divide-border-subtle border-t border-border-subtle pt-3">
                  {full.joinedWorkspaceAt && (
                    <div className="flex items-baseline justify-between gap-3 py-2">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                        {t("profile.memberSinceLabel", { defaultValue: "Member since" })}
                      </dt>
                      <dd className="text-right text-xs text-content-muted">
                        {formatProfileDate(full.joinedWorkspaceAt, i18n.language)}
                      </dd>
                    </div>
                  )}
                  {full.memberSinceOrrbit &&
                    !sameCalendarDay(full.memberSinceOrrbit, full.joinedWorkspaceAt) && (
                      <div className="flex items-baseline justify-between gap-3 py-2">
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                          {t("profile.onOrrbitLabel", { defaultValue: "On Orrbit" })}
                        </dt>
                        <dd className="text-right text-xs text-content-muted">
                          {formatProfileDate(full.memberSinceOrrbit, i18n.language)}
                        </dd>
                      </div>
                    )}
                  {full.lastActiveAt && (
                    <div className="flex items-baseline justify-between gap-3 py-2">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                        {t("profile.lastActiveLabel", { defaultValue: "Last active" })}
                      </dt>
                      <dd className="text-right text-xs text-content-muted">
                        {formatLastActive(full.lastActiveAt, i18n.language)}
                      </dd>
                    </div>
                  )}
                  {full.isSelf && full.email && (
                    <div className="flex items-baseline justify-between gap-3 py-2">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                        {t("profile.email")}
                      </dt>
                      <dd
                        className="truncate text-right text-xs text-content-muted"
                        title={full.email}
                      >
                        {full.email}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function formatProfileDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatLastActive(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function sameCalendarDay(a: string, b: string | null | undefined): boolean {
  if (!b) return false;
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}
