import type { DisplayPresenceStatus, FullProfileDTO } from "@orrbit/shared";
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
import { profileAboutLines, profileDisplayName } from "./profile-display.js";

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
      className="fixed inset-0 z-[75] flex items-start justify-center overflow-y-auto bg-overlay/50 p-4 pt-[6vh] backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("profile.fullTitle")}
        tabIndex={-1}
        className="w-full max-w-lg overflow-visible rounded-2xl border border-border bg-bg-panel shadow-2xl outline-none"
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
          <FullProfileBody
            full={full}
            onClose={onClose}
            onSelectWorkspace={(id) => {
              void selectWorkspace(id);
              onClose();
            }}
            locale={i18n.language}
          />
        ) : null}
      </div>
    </div>
  );
}

function FullProfileBody({
  full,
  onClose,
  onSelectWorkspace,
  locale,
}: {
  full: FullProfileDTO;
  onClose: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  locale: string;
}) {
  const { t } = useTranslation();
  const aboutMeta = profileAboutLines(full);

  return (
    <>
      <div className="relative overflow-hidden rounded-t-2xl">
        <ProfileBanner banner={full.banner} heightClass="h-36" />
        <Button
          size="sm"
          variant="ghost"
          className="absolute right-3 top-3 bg-bg-panel/70 backdrop-blur-sm"
          onClick={onClose}
        >
          {t("common.close")}
        </Button>
      </div>

      <div className="relative px-5 pb-6">
        <div className="-mt-12 mb-3">
          <Avatar
            name={profileDisplayName(full)}
            avatarUrl={full.avatarUrl}
            size={88}
            status={(full.presence as DisplayPresenceStatus) ?? undefined}
            className="ring-[5px] ring-bg-panel"
          />
        </div>

        <h2 className="text-xl font-semibold leading-tight text-content">
          {profileDisplayName(full)}
        </h2>
        {full.personalNickname && (
          <p className="mt-0.5 text-sm text-content-muted">
            {full.workspaceDisplayName || full.displayName}
          </p>
        )}
        {full.username && <p className="text-sm text-content-faint">@{full.username}</p>}

        {full.presence && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-bg-raised px-2.5 py-1 text-xs text-content-muted">
            <PresenceDot status={full.presence as DisplayPresenceStatus} size={8} />
            {t(presenceLabelKey(full.presence as DisplayPresenceStatus))}
          </div>
        )}

        {full.customStatus && (
          <p className="mt-2 rounded-lg bg-bg-raised px-3 py-2 text-sm text-content-muted">
            {full.customStatus.emoji ? `${full.customStatus.emoji} ` : ""}
            {full.customStatus.text}
          </p>
        )}

        {(full.badges.length > 0 || full.roles.length > 0) && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {full.badges.map((badge) => (
              <span
                key={badge.id}
                className="rounded-md bg-brand/15 px-2 py-0.5 text-[11px] font-medium text-brand"
              >
                {t(badge.labelKey, { defaultValue: badge.id })}
              </span>
            ))}
            {full.roles.map((role) => (
              <span
                key={role.id}
                className="rounded-md px-2 py-0.5 text-[11px] font-medium capitalize"
                style={{
                  backgroundColor: role.color ? `${role.color}22` : undefined,
                  color: role.color ?? undefined,
                }}
              >
                {role.name}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 space-y-2">
          <ProfilePrimaryActions profile={full} />
          {!full.isSelf && (
            <div className="flex justify-end">
              <ProfileMoreMenu profile={full} />
            </div>
          )}
        </div>

        {(full.biography || aboutMeta.length > 0) && (
          <section className="mt-6">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
              {t("profile.about")}
            </h3>
            {full.biography && (
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-content-muted">
                {full.biography}
              </p>
            )}
            {aboutMeta.length > 0 && (
              <dl className="mt-3 space-y-1.5">
                {aboutMeta.map((line) => (
                  <div key={line.key} className="flex gap-3 text-sm">
                    <dt className="w-24 shrink-0 text-content-faint">
                      {t(`profile.${line.key}`, { defaultValue: line.key })}
                    </dt>
                    <dd className="min-w-0 text-content-muted">{line.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}

        {(full.websiteUrl || full.socialLinks.length > 0) && (
          <section className="mt-6">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
              {t("profile.links")}
            </h3>
            <ul className="mt-1.5 space-y-1">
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
          <section className="mt-6">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
              {t("profile.mutualWorkspacesTitle")}
            </h3>
            <ul className="mt-2 space-y-1">
              {full.mutualWorkspaces.map((ws) => (
                <li key={ws.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-content hover:bg-bg-hover"
                    onClick={() => onSelectWorkspace(ws.id)}
                  >
                    {ws.iconUrl ? (
                      <img src={ws.iconUrl} alt="" className="h-7 w-7 rounded-md" />
                    ) : (
                      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-bg-raised text-[11px] font-bold">
                        {ws.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                    {ws.roleSummary && (
                      <span className="shrink-0 text-[11px] text-content-faint">
                        {ws.roleSummary}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {full.privateNote && (
          <section className="mt-6 rounded-lg border border-border-subtle bg-bg-raised p-3.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
              {t("profile.yourPrivateNote")}
            </h3>
            <p className="mt-1.5 whitespace-pre-wrap text-sm text-content-muted">
              {full.privateNote}
            </p>
          </section>
        )}

        {(full.joinedWorkspaceAt ||
          full.memberSinceOrrbit ||
          full.lastActiveAt ||
          (full.isSelf && full.email)) && (
          <dl className="mt-6 divide-y divide-border-subtle border-t border-border-subtle pt-2">
            {full.joinedWorkspaceAt && (
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                  {t("profile.memberSinceLabel")}
                </dt>
                <dd className="text-right text-xs text-content-muted">
                  {formatProfileDate(full.joinedWorkspaceAt, locale)}
                </dd>
              </div>
            )}
            {full.memberSinceOrrbit &&
              !sameCalendarDay(full.memberSinceOrrbit, full.joinedWorkspaceAt) && (
                <div className="flex items-baseline justify-between gap-3 py-2.5">
                  <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                    {t("profile.onOrrbitLabel")}
                  </dt>
                  <dd className="text-right text-xs text-content-muted">
                    {formatProfileDate(full.memberSinceOrrbit, locale)}
                  </dd>
                </div>
              )}
            {full.lastActiveAt && (
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                  {t("profile.lastActiveLabel")}
                </dt>
                <dd className="text-right text-xs text-content-muted">
                  {formatLastActive(full.lastActiveAt, locale)}
                </dd>
              </div>
            )}
            {full.isSelf && full.email && (
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-content-faint">
                  {t("profile.email")}
                </dt>
                <dd className="truncate text-right text-xs text-content-muted" title={full.email}>
                  {full.email}
                </dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </>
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
