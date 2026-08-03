import { type MediaAttachmentDTO, VOICE_PLAYBACK_SPEEDS } from "@orrbit/shared";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { selectAllowsMediaPlayback, useAppActivityStore } from "../../store/app-activity.js";
import {
  claimMediaPlayback,
  registerMediaElement,
  releaseMediaPlayback,
} from "../media/media-playback.js";
import { useAuthenticatedMediaUrl } from "../media/useAuthenticatedMediaUrl.js";
import { Icon } from "../ui/Icons.js";
import { voiceProgress } from "./voice-progress.js";

const BAR_COUNT = 40;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function synthesizeWaveform(seed: string, count: number): number[] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    h = (h * 1664525 + 1013904223) >>> 0;
    const envelope = 0.35 + 0.65 * Math.sin((i / count) * Math.PI);
    out.push(0.12 + envelope * ((h % 1000) / 1000) * 0.88);
  }
  return out;
}

function normalizeWaveform(raw: number[] | null | undefined, seed: string): number[] {
  if (!raw || raw.length === 0) return synthesizeWaveform(seed, BAR_COUNT);
  const out: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    const at = (i / Math.max(1, BAR_COUNT - 1)) * (raw.length - 1);
    const lo = Math.floor(at);
    const hi = Math.min(raw.length - 1, lo + 1);
    const t = at - lo;
    const value = (raw[lo] ?? 0) * (1 - t) + (raw[hi] ?? 0) * t;
    out.push(Math.min(1, Math.max(0.12, value)));
  }
  return out;
}

function readDuration(audio: HTMLAudioElement | null, fallback = 0): number {
  if (!audio) return fallback;
  const d = audio.duration;
  if (Number.isFinite(d) && d > 0) return d;
  return fallback;
}

/**
 * Chromium MediaRecorder webm blobs often report duration=Infinity and
 * currentTime stuck at 0 until a huge seek forces the demuxer to scan.
 */
function unlockMediaDuration(audio: HTMLAudioElement): Promise<number> {
  const known = readDuration(audio, 0);
  if (known > 0) return Promise.resolve(known);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("seeked", onSeeked);
      window.clearTimeout(timer);
      try {
        if (audio.currentTime > 0) audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      resolve(value > 0 ? value : 0);
    };

    const onTimeUpdate = () => {
      const d = readDuration(audio, 0);
      if (d > 0) finish(d);
    };
    const onSeeked = () => {
      const d = readDuration(audio, 0);
      if (d > 0) finish(d);
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("seeked", onSeeked);
    const timer = window.setTimeout(() => finish(readDuration(audio, 0)), 1200);

    try {
      // Forces Chromium to compute real duration for webm/opus blobs.
      audio.currentTime = 1e101;
    } catch {
      finish(0);
    }
  });
}

export function isVoiceLikeAttachment(attachment: MediaAttachmentDTO): boolean {
  if (attachment.mediaCategory === "voice" || attachment.mediaCategory === "audio") return true;
  if (attachment.mediaCategory !== "video") return false;
  if (attachment.originalFilename.toLowerCase().startsWith("voice-")) return true;
  const webm =
    attachment.mimeType === "video/webm" ||
    attachment.mimeType === "audio/webm" ||
    attachment.fileExtension === "webm";
  if (!webm) return false;
  return (attachment.width ?? 0) < 16 && (attachment.height ?? 0) < 16;
}

/**
 * Instagram-style voice bubble.
 * Playhead + bar fill share one progress value from audio.currentTime only.
 */
export function VoiceMessagePlayer({
  attachment,
  invert,
  className,
}: {
  attachment: MediaAttachmentDTO;
  invert?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const canPlay = Boolean(attachment.urls.primary || attachment.urls.original);
  const processing = attachment.status === "queued" || attachment.status === "processing";
  const { url, loading } = useAuthenticatedMediaUrl(
    attachment.id,
    attachment.urls.primary ? "primary" : "original",
    canPlay,
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef(0);
  const dragging = useRef(false);
  const unlockPromise = useRef<Promise<number> | null>(null);

  const metaSec = Math.max(0, (attachment.durationMs ?? 0) / 1000);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(metaSec);
  const [speedIndex, setSpeedIndex] = useState(0);

  const bars = useMemo(
    () => normalizeWaveform(attachment.waveform, attachment.id),
    [attachment.waveform, attachment.id],
  );

  const total = duration > 0 ? duration : metaSec;
  const progress = voiceProgress(current, total);

  const stopRaf = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  };

  const ensureUnlocked = () => {
    const audio = audioRef.current;
    if (!audio) return Promise.resolve(0);
    if (!unlockPromise.current) {
      unlockPromise.current = unlockMediaDuration(audio).then((d) => {
        if (d > 0) setDuration((prev) => Math.max(prev, d, metaSec));
        return d;
      });
    }
    return unlockPromise.current;
  };

  const pullTime = () => {
    const audio = audioRef.current;
    if (!audio || dragging.current) return;
    const tNow = audio.currentTime;
    if (Number.isFinite(tNow) && tNow >= 0) {
      setCurrent(tNow);
    }
    const d = readDuration(audio, 0);
    if (d > 0) setDuration((prev) => (d > prev ? d : prev));
  };

  const startRaf = () => {
    stopRaf();
    const tick = () => {
      pullTime();
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const allowsPlayback = useAppActivityStore(selectAllowsMediaPlayback);

  useEffect(() => {
    unlockPromise.current = null;
    setCurrent(0);
    setDuration(metaSec);
    setPlaying(false);
  }, [metaSec]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    return registerMediaElement(audio);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!allowsPlayback && !audio.paused) audio.pause();
  }, [allowsPlayback]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !url) return;

    const onMeta = () => {
      const d = readDuration(audio, 0);
      if (d > 0) {
        setDuration((prev) => Math.max(prev, d, metaSec));
      } else {
        void ensureUnlocked();
      }
    };
    const onTime = () => pullTime();
    const onPlay = () => {
      setPlaying(true);
      startRaf();
    };
    const onPause = () => {
      setPlaying(false);
      stopRaf();
      pullTime();
    };
    const onEnd = () => {
      setPlaying(false);
      stopRaf();
      const d = readDuration(audio, metaSec);
      if (d > 0) setDuration((prev) => Math.max(prev, d));
      setCurrent(0);
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      releaseMediaPlayback(audio);
    };

    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnd);
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) onMeta();

    return () => {
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnd);
      stopRaf();
      releaseMediaPlayback(audio);
    };
    // ensureUnlocked / pullTime / startRaf are stable enough for this element lifecycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, metaSec, pullTime, startRaf, stopRaf, ensureUnlocked]);

  const seekRatio = (clientX: number) => {
    const el = trackRef.current;
    const audio = audioRef.current;
    if (!el || !audio || !(total > 0)) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const next = ratio * total;
    try {
      audio.currentTime = next;
    } catch {
      /* not seekable yet */
    }
    setCurrent(Number.isFinite(audio.currentTime) ? audio.currentTime : next);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    void ensureUnlocked().then(() => seekRatio(event.clientX));
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    seekRatio(event.clientX);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    pullTime();
  };

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio || !url) return;

    if (!audio.paused) {
      audio.pause();
      return;
    }

    claimMediaPlayback(audio);
    audio.playbackRate = VOICE_PLAYBACK_SPEEDS[speedIndex] ?? 1;

    await ensureUnlocked();

    if (audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      await new Promise<void>((resolve) => {
        const done = () => {
          audio.removeEventListener("canplay", done);
          resolve();
        };
        audio.addEventListener("canplay", done);
        window.setTimeout(done, 1500);
      });
    }

    // Make sure unlock seek left us at the start (or keep scrub position).
    if (audio.currentTime > 0 && current < 0.05) {
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
    }

    try {
      await audio.play();
      setPlaying(true);
      startRaf();
    } catch {
      setPlaying(false);
      stopRaf();
    }
  };

  const cycleSpeed = () => {
    const next = (speedIndex + 1) % VOICE_PLAYBACK_SPEEDS.length;
    setSpeedIndex(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = VOICE_PLAYBACK_SPEEDS[next] ?? 1;
    }
  };

  const ready = Boolean(url) && !processing;

  return (
    <div
      className={cn(
        "voice-bubble flex w-full max-w-[320px] items-center gap-2.5 rounded-[22px] px-2.5 py-2",
        invert
          ? "bg-white/15 text-white ring-1 ring-white/15"
          : "border border-border/80 bg-bg-panel text-content",
        className,
      )}
      role="group"
      aria-label={t("composer.voiceMessage", { defaultValue: "Voice message" })}
    >
      {url ? (
        <audio ref={audioRef} src={url} preload="auto" className="hidden" playsInline />
      ) : null}

      <button
        type="button"
        onClick={() => void toggle()}
        disabled={!ready}
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full active:scale-95 disabled:opacity-40",
          invert ? "bg-white text-brand" : "bg-brand text-brand-fg hover:bg-brand-hover",
        )}
        aria-label={
          playing
            ? t("composer.pause", { defaultValue: "Pause" })
            : t("composer.play", { defaultValue: "Play" })
        }
      >
        {loading || processing ? (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <Icon
            name={playing ? "pause" : "play"}
            size={15}
            className={playing ? undefined : "translate-x-px"}
          />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div
          ref={trackRef}
          className="relative h-8 w-full cursor-pointer touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="slider"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(current)}
          aria-label={t("composer.seekVoice", { defaultValue: "Seek voice message" })}
          tabIndex={ready ? 0 : -1}
          onKeyDown={(event) => {
            const audio = audioRef.current;
            if (!(total > 0) || !audio) return;
            const step = event.shiftKey ? 5 : 1;
            if (event.key === "ArrowRight") {
              event.preventDefault();
              void ensureUnlocked().then(() => {
                const next = Math.min(total, (audio.currentTime || current) + step);
                audio.currentTime = next;
                setCurrent(audio.currentTime);
              });
            } else if (event.key === "ArrowLeft") {
              event.preventDefault();
              void ensureUnlocked().then(() => {
                const next = Math.max(0, (audio.currentTime || current) - step);
                audio.currentTime = next;
                setCurrent(audio.currentTime);
              });
            }
          }}
        >
          <div className="absolute inset-0 flex items-center gap-px">
            {bars.map((value, index) => {
              // Bar center vs playhead — same progress used for the cursor.
              const played = (index + 0.5) / bars.length <= progress;
              return (
                <span
                  key={index}
                  className={cn(
                    "min-w-0 flex-1 rounded-full",
                    invert
                      ? played
                        ? "bg-white"
                        : "bg-white/30"
                      : played
                        ? "bg-brand"
                        : "bg-content-faint/40",
                  )}
                  style={{ height: `${Math.round(4 + value * 20)}px` }}
                />
              );
            })}
          </div>
          <span
            className={cn(
              "pointer-events-none absolute top-1/2 z-10 h-[18px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full",
              invert
                ? "bg-white shadow-[0_0_0_2px_rgba(255,255,255,0.3)]"
                : "bg-brand shadow-[0_0_0_2px_rgba(249,115,22,0.35)]",
            )}
            style={{ left: `${progress * 100}%` }}
          />
        </div>

        <div
          className={cn(
            "mt-0.5 flex items-center justify-between text-[11px] tabular-nums",
            invert ? "text-white/75" : "text-content-faint",
          )}
        >
          <span>
            {formatTime(playing || current > 0.05 ? current : 0)}
            <span className="opacity-50"> / </span>
            {formatTime(total)}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            className={cn(
              "rounded px-1 text-[10px] font-semibold",
              invert ? "hover:bg-white/10" : "hover:bg-bg-hover",
            )}
          >
            {VOICE_PLAYBACK_SPEEDS[speedIndex]}×
          </button>
        </div>
      </div>
    </div>
  );
}
