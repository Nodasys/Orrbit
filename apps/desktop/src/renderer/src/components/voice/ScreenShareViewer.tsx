import { useRef } from "react";
import type { ScreenShareViewerQuality } from "../../lib/screen-share.js";
import type { VoiceParticipantView } from "../../lib/voice-session-manager.js";
import { useVoiceStore } from "../../store/voice.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { AudioTrack, VideoTrack } from "./MediaTrack.js";

const QUALITY_OPTIONS: Array<{ value: ScreenShareViewerQuality; label: string }> = [
  { value: "auto", label: "Automatic" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

export function ScreenShareViewer({ participant }: { participant: VoiceParticipantView }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const stopWatching = useVoiceStore((state) => state.stopWatchingScreenShare);
  const stopSharing = useVoiceStore((state) => state.setScreenShare);
  const setMuted = useVoiceStore((state) => state.setScreenStreamMuted);
  const setVolume = useVoiceStore((state) => state.setScreenStreamVolume);
  const setQuality = useVoiceStore((state) => state.setScreenViewerQuality);
  const notice = useVoiceStore((state) => state.session.screenShare.audioUnavailableNotice);

  const fullscreen = () => {
    const node = frameRef.current;
    if (!node) return;
    if (document.fullscreenElement === node) void document.exitFullscreen();
    else void node.requestFullscreen();
  };

  return (
    <div className="overflow-hidden rounded-xl border border-brand/40 bg-black">
      <div ref={frameRef} className="relative aspect-video bg-black">
        {participant.screenShareSubscribing && !participant.screenTrack ? (
          <div className="flex h-full items-center justify-center text-sm text-white/70">
            Connecting to stream…
          </div>
        ) : participant.screenTrack ? (
          <VideoTrack track={participant.screenTrack} fit="contain" />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-white/70">
            Waiting for video…
          </div>
        )}
        {!participant.local && participant.screenAudioTrack && (
          <AudioTrack track={participant.screenAudioTrack} />
        )}
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2">
          <span className="rounded bg-danger px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
            Live
          </span>
          <span className="rounded bg-black/65 px-2 py-1 text-[11px] text-white">
            {participant.local ? "Your screen" : `${participant.displayName}'s screen`}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-bg-panel px-3 py-2">
        {participant.local ? (
          <Button variant="ghost" onClick={() => void stopSharing(false)}>
            Stop sharing
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => void stopWatching(participant.userId)}>
            Stop watching
          </Button>
        )}
        <Button variant="ghost" onClick={fullscreen} aria-label="Toggle fullscreen">
          <Icon name="screen" size={14} />
          <span className="ml-1">Fullscreen</span>
        </Button>
        {!participant.local && participant.screenShareAudioAvailable && (
          <>
            <button
              type="button"
              className="rounded-lg border border-border px-2 py-1 text-[11px] text-content-muted hover:text-content"
              onClick={() => setMuted(participant.userId, !participant.screenStreamMuted)}
            >
              {participant.screenStreamMuted ? "Unmute stream" : "Mute stream"}
            </button>
            <label className="flex items-center gap-2 text-[11px] text-content-muted">
              Volume
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={participant.screenStreamVolume}
                onChange={(event) =>
                  setVolume(participant.userId, Number(event.currentTarget.value))
                }
              />
            </label>
          </>
        )}
        {!participant.local && (
          <label className="ml-auto flex items-center gap-2 text-[11px] text-content-muted">
            Quality
            <select
              className="rounded border border-border bg-bg-raised px-2 py-1 text-content"
              value={participant.viewerQuality}
              onChange={(event) =>
                setQuality(
                  participant.userId,
                  event.currentTarget.value as ScreenShareViewerQuality,
                )
              }
            >
              {QUALITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {participant.local && notice && (
          <p className="w-full text-[11px] text-content-muted">{notice}</p>
        )}
        {!participant.local && !participant.screenShareAudioAvailable && (
          <p className="text-[11px] text-content-muted">No system audio on this stream.</p>
        )}
      </div>
    </div>
  );
}
