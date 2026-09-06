import type { VoiceModerationAction } from "@orrbit/shared";
import { useState } from "react";
import type { VoiceParticipantView } from "../../lib/voice-session-manager.js";
import { useChatStore } from "../../store/chat.js";
import { useVoiceStore } from "../../store/voice.js";
import { Avatar } from "../ui/Avatar.js";
import { Icon } from "../ui/Icons.js";
import { AudioTrack, VideoTrack } from "./MediaTrack.js";

export function ParticipantTile({ participant }: { participant: VoiceParticipantView }) {
  const session = useVoiceStore((state) => state.session);
  const setMuted = useVoiceStore((state) => state.setParticipantMuted);
  const setVolume = useVoiceStore((state) => state.setParticipantVolume);
  const moderate = useVoiceStore((state) => state.moderateParticipant);
  const presenceByChannel = useVoiceStore((state) => state.presenceByChannel);
  const activeCall = useVoiceStore((state) => state.activeCall);
  const channels = useChatStore((state) => state.channels);
  const [menuOpen, setMenuOpen] = useState(false);
  const moderation = session.channelId
    ? presenceByChannel[session.channelId]?.participants.find(
        (item) => item.userId === participant.userId,
      )
    : activeCall?.participants.find((item) => item.userId === participant.userId)?.moderation;
  const destinations = channels.filter(
    (channel) => channel.kind === "VOICE" && channel.id !== session.channelId,
  );

  return (
    <article
      className={`group relative aspect-video min-h-36 overflow-hidden rounded-xl border bg-bg-raised shadow-sm ${
        participant.speaking ? "border-brand ring-2 ring-brand/35" : "border-border"
      }`}
      aria-label={`${participant.displayName}${participant.speaking ? ", speaking" : ""}`}
    >
      {participant.cameraTrack ? (
        <VideoTrack track={participant.cameraTrack} mirrored={participant.local} />
      ) : (
        <div className="flex h-full items-center justify-center bg-gradient-to-br from-bg-raised to-bg-sidebar">
          <Avatar name={participant.displayName} avatarUrl={participant.avatarUrl} size={64} />
        </div>
      )}
      {!participant.local && participant.audioTrack && (
        <AudioTrack track={participant.audioTrack} />
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/80 to-transparent p-3 pt-10 text-white">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold">
            {participant.displayName} {participant.local ? "(You)" : ""}
          </p>
          <p className="text-[10px] text-white/70">
            {participant.quality} · {participant.microphoneEnabled ? "microphone on" : "muted"}
            {participant.screenShareAvailable ? " · sharing screen" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {!participant.local &&
            participant.screenShareAvailable &&
            !participant.screenShareViewing && (
              <button
                type="button"
                className="rounded bg-brand px-2 py-1 text-[10px] font-semibold text-white"
                onClick={(event) => {
                  event.stopPropagation();
                  void useVoiceStore.getState().watchScreenShare(participant.userId);
                }}
              >
                {participant.screenShareSubscribing ? "…" : "Watch"}
              </button>
            )}
          {!participant.local && participant.screenShareViewing && (
            <button
              type="button"
              className="rounded bg-white/15 px-2 py-1 text-[10px] font-semibold text-white"
              onClick={(event) => {
                event.stopPropagation();
                void useVoiceStore.getState().stopWatchingScreenShare(participant.userId);
              }}
            >
              Stop
            </button>
          )}
          {!participant.local && (
            <button
              type="button"
              aria-label={`Playback settings for ${participant.displayName}`}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="rounded-md bg-black/40 p-1.5 hover:bg-black/70"
            >
              <Icon name={participant.mutedByMe ? "volumeMute" : "volume"} size={15} />
            </button>
          )}
        </div>
      </div>
      {menuOpen && !participant.local && (
        <div className="absolute bottom-12 right-2 z-10 w-52 space-y-2 rounded-lg border border-border bg-bg-panel p-3 text-content shadow-xl">
          <label className="flex items-center gap-2 text-[11px]">
            <input
              type="checkbox"
              checked={participant.mutedByMe}
              onChange={(event) => setMuted(participant.userId, event.target.checked)}
            />
            Mute locally
          </label>
          <label className="block text-[10px] text-content-muted">
            Playback volume {Math.round(participant.volume * 100)}%
            <input
              className="mt-1 w-full accent-brand"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={participant.volume}
              onChange={(event) => setVolume(participant.userId, Number(event.target.value))}
            />
          </label>
          {session.canModerate && (
            <div className="grid grid-cols-2 gap-1 border-t border-border pt-2">
              {(
                [
                  [
                    moderation?.serverMuted ? "server_unmute" : "server_mute",
                    moderation?.serverMuted ? "Remove mute" : "Server mute",
                  ],
                  [
                    moderation?.serverDeafened ? "server_undeafen" : "server_deafen",
                    moderation?.serverDeafened ? "Remove deafen" : "Server deafen",
                  ],
                  [
                    moderation?.videoAllowed === false ? "enable_video" : "disable_video",
                    moderation?.videoAllowed === false ? "Enable video" : "Disable video",
                  ],
                  [
                    moderation?.screenShareAllowed === false
                      ? "enable_screen_share"
                      : "disable_screen_share",
                    moderation?.screenShareAllowed === false ? "Enable share" : "Disable share",
                  ],
                  ["disconnect", "Disconnect"],
                ] as Array<[VoiceModerationAction, string]>
              ).map(([action, label]) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => void moderate(action, participant.userId)}
                  className="rounded px-1.5 py-1 text-left text-[9px] text-content-muted hover:bg-bg-hover hover:text-content"
                >
                  {label}
                </button>
              ))}
              {destinations.length > 0 && (
                <select
                  aria-label={`Move ${participant.displayName} to another voice channel`}
                  defaultValue=""
                  onChange={(event) => {
                    if (event.target.value)
                      void moderate("move", participant.userId, event.target.value);
                    event.target.value = "";
                  }}
                  className="col-span-2 rounded border border-border bg-bg-raised px-1.5 py-1 text-[9px] text-content-muted"
                >
                  <option value="">Move to…</option>
                  {destinations.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channel.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
