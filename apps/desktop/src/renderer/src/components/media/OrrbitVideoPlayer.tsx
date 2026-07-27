import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MediaAttachmentDTO } from "@orrbit/shared";
import { useAuthenticatedMediaUrl } from "./useAuthenticatedMediaUrl.js";
import {
  claimMediaPlayback,
  registerMediaElement,
} from "./media-playback.js";
import { buildMediaAttachmentMenu } from "./media-context-menu.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import type { ContextMenuEntry } from "../../store/contextMenu.js";
import { useToastStore } from "../../store/toast.js";
import { useDataSaver } from "../../hooks/useDataSaver.js";
import { useInViewport } from "../../hooks/useInViewport.js";
import {
  selectAllowsMediaPlayback,
  selectAllowsMediaPreload,
  useAppActivityStore,
} from "../../store/app-activity.js";
import { Icon } from "../ui/Icons.js";
import { cn } from "../../lib/cn.js";
import { useSettingsStore } from "../../store/settings.js";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function OrrbitVideoPlayer({ attachment }: { attachment: MediaAttachmentDTO }) {
  const { t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);
  const { active: dataSaver, prefs } = useDataSaver();
  const [viewportRef, inView] = useInViewport<HTMLDivElement>();
  const allowsPlayback = useAppActivityStore(selectAllowsMediaPlayback);
  const allowsPreload = useAppActivityStore(selectAllowsMediaPreload);
  const automaticVideo = useSettingsStore(
    (state) => state.machine?.autoDownloadVideos ?? false,
  );
  const automaticLimit = useSettingsStore(
    (state) => state.machine?.maximumAutomaticDownloadBytes ?? 25 * 1024 * 1024,
  );
  const canPlay = Boolean(attachment.urls.primary || attachment.urls.original);
  const processing =
    attachment.status === "queued" || attachment.status === "processing";
  const [userStarted, setUserStarted] = useState(false);
  const loadMedia =
    canPlay &&
    (userStarted ||
      (inView &&
        allowsPreload &&
        automaticVideo &&
        attachment.originalSizeBytes <= automaticLimit));
  const { url, loading, error } = useAuthenticatedMediaUrl(
    attachment.id,
    attachment.urls.primary ? "primary" : "original",
    loadMedia,
  );
  const { url: poster } = useAuthenticatedMediaUrl(
    attachment.id,
    "poster",
    Boolean(attachment.urls.poster) && (userStarted || (inView && allowsPreload)),
  );

  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [localMenu, setLocalMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuEntry[];
  } | null>(null);
  const seeking = useRef(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === viewportRef.current);
      setLocalMenu(null);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [viewportRef]);

  const revealControls = useCallback(() => {
    setShowControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setShowControls(false);
    }, 2500);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    return registerMediaElement(video);
  }, [url]);

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
    video.playbackRate = speed;
  }, [muted, speed, volume]);

  // Pause when scrolled away or window leaves focused use (prefs resume on focus).
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if ((!inView || !allowsPlayback) && !video.paused) {
      video.pause();
    }
  }, [allowsPlayback, inView]);

  const menuItems = useCallback((): ContextMenuEntry[] => {
    return buildMediaAttachmentMenu({
      attachment,
      t,
      onCopied: () => pushToast(t("media.copied"), "success"),
      onCopyFailed: () => pushToast(t("media.copyFailed"), "error"),
      onDownloadFailed: () => pushToast(t("media.downloadFailed"), "error"),
    });
  }, [attachment, pushToast, t]);

  const onMediaContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const items = menuItems();
    // Fullscreen top-layer hides body portals — keep the menu inside the player.
    if (document.fullscreenElement === viewportRef.current && viewportRef.current) {
      const rect = viewportRef.current.getBoundingClientRect();
      setLocalMenu({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        items,
      });
      return;
    }
    setLocalMenu(null);
    openContextMenu(event, items);
  };

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) {
      setUserStarted(true);
      return;
    }
    if (video.paused) {
      setUserStarted(true);
      claimMediaPlayback(video);
      try {
        await video.play();
        setPlaying(true);
        revealControls();
      } catch {
        setMediaError(true);
      }
    } else {
      video.pause();
      setPlaying(false);
      setShowControls(true);
    }
  };

  const seekRatio = (clientX: number, track: HTMLElement) => {
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = ratio * video.duration;
    setCurrent(video.currentTime);
  };

  const toggleFullscreen = async () => {
    const root = viewportRef.current;
    if (!root) return;
    try {
      if (document.fullscreenElement === root) {
        await document.exitFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        await root.requestFullscreen();
      } else {
        await root.requestFullscreen();
      }
    } catch {
      // Fullscreen API unavailable — ignore.
    }
  };

  if (!canPlay) {
    return (
      <div className="rounded-md bg-overlay/30 px-3 py-8 text-center text-[11px] text-content-faint">
        {processing ? t("media.videoProcessing") : t("media.videoError")}
      </div>
    );
  }

  const progress = duration > 0 ? current / duration : 0;
  const preloadAttr =
    !allowsPreload || dataSaver || !prefs.preloadMedia || !prefs.autoplayVideos
      ? "none"
      : "metadata";

  return (
    <div
      ref={viewportRef}
      className={cn(
        "group relative w-full max-h-72 overflow-hidden rounded-md bg-black outline-none focus-visible:ring-2 focus-visible:ring-brand",
        // CSS :fullscreen is authoritative — React state can lag one frame after requestFullscreen.
        "[&:fullscreen]:flex [&:fullscreen]:h-full [&:fullscreen]:max-h-none [&:fullscreen]:w-full [&:fullscreen]:flex-col [&:fullscreen]:rounded-none",
      )}
      tabIndex={0}
      role="region"
      aria-label={attachment.originalFilename}
      onMouseMove={revealControls}
      onMouseLeave={() => {
        if (playing) setShowControls(false);
      }}
      onContextMenu={onMediaContextMenu}
      onKeyDown={(event) => {
        const target = event.target as HTMLElement;
        if (
          target !== event.currentTarget &&
          target.tagName !== "BUTTON" &&
          target.tagName !== "INPUT"
        ) {
          return;
        }
        if (event.key === " " || event.key === "k") {
          event.preventDefault();
          void togglePlay();
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          if (videoRef.current) {
            videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 5);
          }
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          if (videoRef.current) {
            videoRef.current.currentTime = Math.min(
              videoRef.current.duration || 0,
              videoRef.current.currentTime + 5,
            );
          }
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          setVolume((value) => Math.min(1, value + 0.05));
          setMuted(false);
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          setVolume((value) => Math.max(0, value - 0.05));
        } else if (event.key === "m") {
          event.preventDefault();
          setMuted((value) => !value);
        } else if (event.key === "f") {
          event.preventDefault();
          void toggleFullscreen();
        } else if (event.key === "Escape" && document.fullscreenElement === viewportRef.current) {
          event.preventDefault();
          void document.exitFullscreen();
        }
      }}
    >
      <div className="relative flex min-h-0 max-h-72 items-center justify-center group-[:fullscreen]:max-h-none group-[:fullscreen]:flex-1 group-[:fullscreen]:h-full">
        {!url ? (
          <div className="px-3 py-8 text-center text-[11px] text-content-faint">
            {error || mediaError
              ? t("media.videoError")
              : loading || userStarted || !inView
                ? t("media.videoLoading")
                : t("desktopSystems.performance.loadVideo")}
          </div>
        ) : (
          <video
            ref={videoRef}
            src={url}
            poster={poster ?? undefined}
            playsInline
            preload={preloadAttr}
            className="max-h-72 w-full bg-black object-contain group-[:fullscreen]:h-full group-[:fullscreen]:max-h-full group-[:fullscreen]:w-full group-[:fullscreen]:max-w-full"
            onClick={() => {
              setLocalMenu(null);
              void togglePlay();
            }}
            onPlay={() => {
              if (videoRef.current) claimMediaPlayback(videoRef.current);
              setPlaying(true);
              setUserStarted(true);
            }}
            onPause={() => setPlaying(false)}
            onTimeUpdate={() => {
              if (!seeking.current && videoRef.current) setCurrent(videoRef.current.currentTime);
            }}
            onLoadedMetadata={() => {
              if (videoRef.current) setDuration(videoRef.current.duration);
            }}
            onProgress={() => {
              const video = videoRef.current;
              if (!video || video.buffered.length === 0) return;
              setBuffered(video.buffered.end(video.buffered.length - 1));
            }}
            onError={() => setMediaError(true)}
            onWaiting={() => setShowControls(true)}
          />
        )}
      </div>

      {(mediaError || error) && (
        <div className="absolute inset-0 flex items-center justify-center bg-overlay/60 px-3 text-center text-xs text-white">
          {t("media.videoError")}
        </div>
      )}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-2 pt-8 transition-opacity",
          showControls || !playing ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <div
          className="group/seek relative mb-2 h-1.5 cursor-pointer rounded-full bg-white/25"
          role="slider"
          aria-label={`${formatTime(current)} / ${formatTime(duration)}`}
          aria-valuemin={0}
          aria-valuemax={Math.floor(duration) || 0}
          aria-valuenow={Math.floor(current)}
          onPointerDown={(event) => {
            seeking.current = true;
            seekRatio(event.clientX, event.currentTarget);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!seeking.current) return;
            seekRatio(event.clientX, event.currentTarget);
          }}
          onPointerUp={() => {
            seeking.current = false;
          }}
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-white/40"
            style={{
              width: `${duration > 0 ? (buffered / duration) * 100 : 0}%`,
            }}
          />
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-brand"
            style={{ width: `${progress * 100}%` }}
          />
          <div
            className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white opacity-0 shadow group-hover/seek:opacity-100"
            style={{ left: `calc(${progress * 100}% - 6px)` }}
          />
        </div>

        <div className="flex items-center gap-1.5 text-white">
          <ControlButton
            label={playing ? t("media.pause") : t("media.play")}
            onClick={() => void togglePlay()}
          >
            <Icon name={playing ? "pause" : "play"} size={16} />
          </ControlButton>
          <span className="min-w-[4.5rem] text-[11px] tabular-nums text-white/90">
            {formatTime(current)} / {formatTime(duration)}
          </span>
          <ControlButton
            label={muted || volume === 0 ? t("media.unmute") : t("media.mute")}
            onClick={() => setMuted((value) => !value)}
          >
            <Icon name={muted || volume === 0 ? "volumeMute" : "volume"} size={16} />
          </ControlButton>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            aria-label={t("media.volume")}
            className="h-1 w-16 cursor-pointer accent-[var(--color-brand,#f97316)]"
            onChange={(event) => {
              const next = Number(event.target.value);
              setVolume(next);
              setMuted(next === 0);
            }}
          />
          <div className="relative ml-auto">
            <ControlButton
              label={t("media.playbackSpeed")}
              onClick={() => setSpeedOpen((open) => !open)}
            >
              <span className="text-[11px] tabular-nums">{speed}×</span>
            </ControlButton>
            {speedOpen && (
              <div className="absolute bottom-8 right-0 z-10 min-w-[4.5rem] rounded-md border border-white/15 bg-overlay/90 py-1 shadow-lg">
                {SPEEDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={cn(
                      "block w-full px-3 py-1 text-left text-[11px] hover:bg-white/10",
                      value === speed && "text-brand",
                    )}
                    onClick={() => {
                      setSpeed(value);
                      setSpeedOpen(false);
                    }}
                  >
                    {value}×
                  </button>
                ))}
              </div>
            )}
          </div>
          <ControlButton
            label={isFullscreen ? t("media.exitFullscreen") : t("media.fullscreen")}
            onClick={() => void toggleFullscreen()}
          >
            <Icon name="expand" size={16} />
          </ControlButton>
        </div>
      </div>

      {localMenu && (
        <LocalMediaMenu
          x={localMenu.x}
          y={localMenu.y}
          items={localMenu.items}
          onClose={() => setLocalMenu(null)}
        />
      )}
    </div>
  );
}

function LocalMediaMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: ContextMenuEntry[];
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [onClose]);

  return (
    <div
      className="absolute z-[30] min-w-[180px] max-w-[240px] rounded-md border border-white/15 bg-bg-panel p-1 shadow-2xl"
      style={{ left: x, top: y }}
      role="menu"
      onMouseDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) => {
        if (item.type === "separator") {
          return <div key={`sep-${index}`} className="my-1 border-t border-border" />;
        }
        if (item.type !== "action") return null;
        return (
          <button
            key={`action-${index}`}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className="flex w-full items-center rounded px-2 py-1.5 text-left text-[12px] text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-50"
            onClick={() => {
              if (item.disabled) return;
              item.onClick();
              onClose();
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function ControlButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="rounded p-1.5 text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
      onClick={onClick}
    >
      {children}
    </button>
  );
}
