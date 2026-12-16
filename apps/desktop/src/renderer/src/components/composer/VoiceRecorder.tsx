import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

function pickMimeType(): string | undefined {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  if (typeof MediaRecorder === "undefined") return undefined;
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Live mic levels → decorative bars while recording. */
function useLiveLevels(stream: MediaStream | null, active: boolean): number[] {
  const [levels, setLevels] = useState(() => Array.from({ length: 28 }, () => 0.15));
  useEffect(() => {
    if (!stream || !active) return;
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      const next: number[] = [];
      const step = Math.max(1, Math.floor(data.length / 28));
      for (let i = 0; i < 28; i++) {
        const v = data[i * step] ?? 0;
        next.push(0.12 + (v / 255) * 0.88);
      }
      setLevels(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
  }, [stream, active]);
  return levels;
}

export function VoiceRecorder({
  maxDurationSeconds,
  disabled,
  onRecorded,
  onCancel,
}: {
  maxDurationSeconds: number;
  disabled?: boolean;
  onRecorded: (file: File, durationSec: number) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAt = useRef(0);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const levels = useLiveLevels(liveStream, recording);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setLiveStream(null);
  };

  useEffect(() => {
    return () => {
      stopTracks();
      if (timerRef.current) clearInterval(timerRef.current);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl, stopTracks]);

  const start = async () => {
    if (disabled || recording) return;
    setError(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setPreviewFile(null);
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setLiveStream(stream);
      const mimeType = pickMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorder.current = recorder;
      chunks.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      recorder.onstop = () => {
        const type = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunks.current, { type });
        const durationSec = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
        const file = new File([blob], `voice-${Date.now()}.webm`, { type });
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        setPreviewFile(file);
        setElapsed(durationSec);
        stopTracks();
      };
      recorder.start(200);
      startedAt.current = Date.now();
      setRecording(true);
      setElapsed(0);
      timerRef.current = setInterval(() => {
        const sec = Math.round((Date.now() - startedAt.current) / 1000);
        setElapsed(sec);
        if (sec >= maxDurationSeconds) {
          stop();
        }
      }, 250);
    } catch {
      setError(
        t("composer.micDenied", {
          defaultValue: "Microphone permission denied or unavailable",
        }),
      );
    }
  };

  const stop = () => {
    if (!mediaRecorder.current || mediaRecorder.current.state === "inactive") return;
    mediaRecorder.current.stop();
    setRecording(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const cancel = () => {
    if (recording) {
      mediaRecorder.current?.stop();
      setRecording(false);
      chunks.current = [];
    }
    if (timerRef.current) clearInterval(timerRef.current);
    stopTracks();
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPreviewPlaying(false);
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewFile(null);
    setElapsed(0);
    onCancel?.();
  };

  const togglePreview = async () => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      setPreviewPlaying(false);
      return;
    }
    await audio.play();
    setPreviewPlaying(true);
  };

  const send = () => {
    if (!previewFile) return;
    onRecorded(previewFile, elapsed);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewFile(null);
    setElapsed(0);
    setPreviewPlaying(false);
  };

  return (
    <div
      className={cn(
        "flex animate-slide-down items-center gap-2 rounded-xl border border-border bg-bg-panel px-2.5 py-2",
        recording && "border-danger/40",
      )}
    >
      {!previewFile && !recording && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void start()}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-brand px-3 text-[12px] font-medium text-brand-fg hover:bg-brand-hover disabled:opacity-50"
          aria-label={t("composer.recordVoice", { defaultValue: "Record voice message" })}
        >
          <Icon name="mic" size={14} />
          {t("composer.record", { defaultValue: "Record" })}
        </button>
      )}

      {recording && (
        <>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger/15">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" />
          </span>
          <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px]">
            {levels.map((value, index) => (
              <span
                key={index}
                className="w-[3px] shrink-0 rounded-full bg-danger/80"
                style={{ height: `${Math.round(4 + value * 24)}px` }}
              />
            ))}
          </div>
          <span className="shrink-0 text-[12px] tabular-nums text-danger">
            {formatElapsed(elapsed)}
          </span>
          <button
            type="button"
            onClick={stop}
            className="rounded-full bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-fg"
          >
            {t("composer.stop", { defaultValue: "Stop" })}
          </button>
          <button
            type="button"
            onClick={cancel}
            className="rounded-full px-2 py-1.5 text-[12px] text-content-muted hover:bg-bg-hover"
          >
            {t("common.cancel", { defaultValue: "Cancel" })}
          </button>
        </>
      )}

      {previewFile && previewUrl && (
        <>
          <audio
            ref={previewAudioRef}
            src={previewUrl}
            preload="metadata"
            className="hidden"
            onEnded={() => setPreviewPlaying(false)}
          />
          <button
            type="button"
            onClick={() => void togglePreview()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg"
            aria-label={
              previewPlaying
                ? t("composer.pause", { defaultValue: "Pause" })
                : t("composer.play", { defaultValue: "Play" })
            }
          >
            <Icon
              name={previewPlaying ? "pause" : "play"}
              size={16}
              className={previewPlaying ? undefined : "translate-x-px"}
            />
          </button>
          <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px]">
            {Array.from({ length: 28 }, (_, i) => {
              const envelope = 0.25 + 0.75 * Math.sin((i / 27) * Math.PI);
              return (
                <span
                  key={i}
                  className="w-[3px] shrink-0 rounded-full bg-brand/70"
                  style={{
                    height: `${Math.round(4 + envelope * (0.4 + ((i * 7) % 10) / 10) * 22)}px`,
                  }}
                />
              );
            })}
          </div>
          <span className="shrink-0 text-[12px] tabular-nums text-content-faint">
            {formatElapsed(elapsed)}
          </span>
          <button
            type="button"
            onClick={send}
            className="rounded-full bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-fg"
          >
            {t("composer.useRecording", { defaultValue: "Use recording" })}
          </button>
          <button
            type="button"
            onClick={cancel}
            className="rounded-full p-1.5 text-content-muted hover:bg-bg-hover"
            aria-label={t("common.delete", { defaultValue: "Delete" })}
          >
            <Icon name="close" size={14} />
          </button>
        </>
      )}

      {error && <p className="w-full text-[11px] text-danger">{error}</p>}
    </div>
  );
}
