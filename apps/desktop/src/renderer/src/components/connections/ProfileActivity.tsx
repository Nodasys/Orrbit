import type { LinkedAccountDTO, ListeningDTO } from "@orrbit/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { formatTrackTime, type LiveListening, listeningPosition } from "../../lib/listening.js";
import { openExternalUrl } from "../../lib/openExternal.js";
import { useListening, useListeningArtwork } from "../../store/listening.js";
import { Icon } from "../ui/Icons.js";
import { PROVIDER_NAMES, ProviderLogo } from "./ProviderLogo.js";

function useNow(active: boolean, everyMs = 1_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}

/** One line under a name in member lists: ♪ Title · Artist. */
export function ListeningLine({
  listening,
  className,
}: {
  listening: ListeningDTO;
  className?: string;
}) {
  const { t } = useTranslation();
  const label = listening.artist ? `${listening.title} · ${listening.artist}` : listening.title;
  return (
    <span
      className={cn("flex min-w-0 items-center gap-1 text-[11.5px] text-success", className)}
      title={t(listening.paused ? "listening.pausedOnApp" : "listening.onApp", {
        app: listening.appName,
        track: label,
      })}
    >
      <Icon name={listening.paused ? "pause" : "music"} size={11} className="shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  );
}

/** Profile card block: player, title, artist and a live progress bar. */
export function ListeningCard({
  listening: given,
  userId,
}: {
  listening?: ListeningDTO | null;
  userId: string;
}) {
  const { t } = useTranslation();
  // Live updates win over what the profile request returned.
  const live = useListening(userId);
  // The profile answer counts from when it arrived, like live updates.
  const fromProfile = useMemo<LiveListening | null>(
    () => (given ? { ...given, receivedAt: Date.now() } : null),
    [given],
  );
  const listening = live ?? fromProfile;
  const cover = useListeningArtwork(listening?.artworkId);
  const now = useNow(Boolean(listening?.durationMs && !listening.paused));
  if (!listening || Date.parse(listening.expiresAt) <= now) return null;
  const position = listeningPosition(listening, now);
  const progress =
    position !== null && listening.durationMs ? position / listening.durationMs : null;

  return (
    <div className="relative overflow-hidden rounded-xl border border-border-subtle bg-bg-raised/60 p-3">
      {cover && (
        // The cover, blurred far out, tints the card like the player would.
        <img
          src={cover}
          alt=""
          aria-hidden
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-25 blur-2xl saturate-150"
        />
      )}
      <div className="relative">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-content-faint">
          {t(listening.paused ? "listening.pausedTitle" : "listening.title", {
            app: listening.appName,
          })}
        </p>
        <div className="mt-2 flex items-center gap-3">
          <span
            className={cn(
              "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-success/30 to-brand/25 text-success",
              cover ? "h-14 w-14 shadow-md ring-1 ring-black/10" : "h-11 w-11",
            )}
          >
            {cover ? (
              <img
                src={cover}
                alt={t("listening.coverAlt", { album: listening.album || listening.title })}
                draggable={false}
                className="h-full w-full object-cover"
              />
            ) : (
              <Icon name="music" size={20} />
            )}
            {!listening.paused && (
              <span
                className={cn(
                  "orrbit-eq absolute bottom-1 right-1 flex items-end gap-[2px]",
                  cover && "rounded-sm bg-black/50 p-[2px]",
                )}
                aria-hidden
              >
                <span />
                <span />
                <span />
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-content" title={listening.title}>
              {listening.title}
            </p>
            {listening.artist && (
              <p className="truncate text-[12.5px] text-content-muted">
                {t("listening.by", { artist: listening.artist })}
              </p>
            )}
            {listening.album && (
              <p className="truncate text-xs text-content-faint">
                {t("listening.onAlbum", { album: listening.album })}
              </p>
            )}
          </div>
        </div>
        {progress !== null && listening.durationMs && (
          <div className="mt-2.5">
            <div className="h-1 overflow-hidden rounded-full bg-bg-hover">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-1000 ease-linear",
                  listening.paused ? "bg-content-faint" : "bg-success",
                )}
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[10.5px] tabular-nums text-content-faint">
              <span>{formatTrackTime(position ?? 0)}</span>
              <span>{formatTrackTime(listening.durationMs)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Linked Discord / GitHub / Steam accounts, each opening its public profile. */
export function LinkedAccountChips({ accounts }: { accounts: LinkedAccountDTO[] }) {
  const { t } = useTranslation();
  if (accounts.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {accounts.map((account) => {
        const label = account.displayName ?? account.username;
        const content = (
          <>
            <ProviderLogo provider={account.provider} size={20} tile />
            <span className="min-w-0 truncate">{label}</span>
            {account.profileUrl && (
              <Icon name="external" size={11} className="shrink-0 text-content-faint" />
            )}
          </>
        );
        const chipClass =
          "flex max-w-[15rem] items-center gap-2 rounded-lg border border-border-subtle bg-bg py-1 pl-1 pr-2.5 text-[12.5px] font-medium text-content";
        return (
          <li key={account.id}>
            {account.profileUrl ? (
              <button
                type="button"
                onClick={() => void openExternalUrl(account.profileUrl!)}
                title={t("connections.openOn", { service: PROVIDER_NAMES[account.provider] })}
                className={cn(chipClass, "transition-colors hover:border-border hover:bg-bg-hover")}
              >
                {content}
              </button>
            ) : (
              <span className={chipClass}>{content}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
