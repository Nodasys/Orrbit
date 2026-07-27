import { useState } from "react";
import type { MediaAttachmentDTO } from "@orrbit/shared";
import { useAuthenticatedMediaUrl } from "./useAuthenticatedMediaUrl.js";
import { useDataSaver } from "../../hooks/useDataSaver.js";
import { cn } from "../../lib/cn.js";
import { useTranslation } from "react-i18next";
import { useSettingsStore } from "../../store/settings.js";
import { useAppActivityStore } from "../../store/app-activity.js";

/**
 * Reserved-ratio container → thumbnail → optional full override.
 * Spoiler media uses a neutral cover (no recognizable blur).
 */
export function ProgressiveImage({
  attachment,
  className,
  onOpen,
  alt,
}: {
  attachment: MediaAttachmentDTO;
  className?: string;
  onOpen?: () => void;
  alt?: string;
}) {
  const { t } = useTranslation();
  const { active, preferredVariant } = useDataSaver();
  const automatic = useSettingsStore((state) => state.machine?.autoDownloadImages ?? true);
  const automaticLimit = useSettingsStore(
    (state) => state.machine?.maximumAutomaticDownloadBytes ?? 25 * 1024 * 1024,
  );
  const policyAllowsAutomatic = useAppActivityStore(
    (state) => state.policy.allowAutomaticDownloads,
  );
  const [forceFull, setForceFull] = useState(false);
  const automaticEligible =
    automatic &&
    policyAllowsAutomatic &&
    attachment.originalSizeBytes <= automaticLimit;
  const spoiler = Boolean(attachment.isSpoiler);
  const variant = spoiler ? "thumbnail" : preferredVariant(forceFull);
  const { url, loading, error } = useAuthenticatedMediaUrl(
    attachment.id,
    attachment.urls[variant] ? variant : attachment.urls.thumbnail ? "thumbnail" : "primary",
    Boolean(attachment.urls.thumbnail || attachment.urls.preview || attachment.urls.primary) &&
      !spoiler &&
      (forceFull || automaticEligible),
  );

  const ratio =
    attachment.width && attachment.height
      ? `${attachment.width} / ${attachment.height}`
      : "4 / 3";

  return (
    <div
      className={cn("relative overflow-hidden bg-bg-raised", className)}
      style={{ aspectRatio: ratio }}
    >
      {spoiler ? (
        <button
          type="button"
          className="flex h-full w-full items-center justify-center bg-bg-panel text-[11px] text-content-faint"
          onClick={onOpen}
        >
          Spoiler image
        </button>
      ) : (
        <>
          {!forceFull && !automaticEligible && !url && (
            <button
              type="button"
              className="absolute inset-0 flex items-center justify-center text-[11px] text-content-muted"
              onClick={() => setForceFull(true)}
            >
              {t("desktopSystems.performance.loadImage")}
            </button>
          )}
          {loading && (
            <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-bg-hover to-bg-panel" />
          )}
          {url && (
            <img
              src={url}
              alt={alt ?? attachment.originalFilename}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
              onClick={onOpen}
            />
          )}
          {error && (
            <button
              type="button"
              className="absolute inset-0 flex items-center justify-center text-[11px] text-content-faint"
              onClick={() => setForceFull(true)}
            >
              {t("common.retry", { defaultValue: "Retry" })}
            </button>
          )}
          {active && !forceFull && (
            <button
              type="button"
              className="absolute bottom-1 right-1 rounded bg-overlay/55 px-1.5 py-0.5 text-[10px] text-white"
              onClick={(e) => {
                e.stopPropagation();
                setForceFull(true);
              }}
            >
              {t("desktopSystems.performance.loadFullQuality")}
            </button>
          )}
        </>
      )}
    </div>
  );
}
