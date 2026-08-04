import type { ChannelDTO } from "@orrbit/shared";
import { useState } from "react";
import { useVoiceStore } from "../../store/voice.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { AudioTrack, VideoTrack } from "./MediaTrack.js";
import { ParticipantTile } from "./ParticipantTile.js";

export function VoiceChannelView({ channel }: { channel: ChannelDTO }) {
  const session = useVoiceStore((state) => state.session);
  const join = useVoiceStore((state) => state.joinChannel);
  const error = useVoiceStore((state) => state.error);
  const connectedHere = session.channelId === channel.id && session.state !== "disconnected";

  if (!connectedHere) {
    return (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center bg-bg-panel px-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-brand/30 bg-brand/10 text-brand">
          <Icon name="volume" size={28} />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-content">{channel.name}</h2>
        <p className="mt-2 max-w-md text-xs leading-5 text-content-muted">
          Join muted, then enable your microphone or camera when you are ready. Voice and video are
          encrypted in transit and routed through the Orrbit media server. End-to-end encryption is
          not currently available.
        </p>
        <Button className="mt-5" onClick={() => void join(channel.id, channel.name)}>
          Join voice
        </Button>
        {error && (
          <p role="alert" className="mt-3 text-xs text-danger-fg">
            {error}
          </p>
        )}
      </main>
    );
  }

  return <VoiceRoomContent title={channel.name} />;
}

export function VoiceRoomContent({ title }: { title: string }) {
  const session = useVoiceStore((state) => state.session);
  const [pinnedUserId, setPinnedUserId] = useState<string | null>(null);
  const screenShares = session.participants.filter((participant) => participant.screenTrack);
  const pinned = session.participants.find((participant) => participant.userId === pinnedUserId);

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-panel"
      aria-label={`${title} media room`}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div>
          <h2 className="text-sm font-semibold text-content">{title}</h2>
          <p className="text-[10px] text-content-faint">
            {session.state} · {session.participants.length} connected
          </p>
        </div>
        <span className="rounded-full bg-bg-raised px-2 py-1 text-[9px] uppercase text-content-muted">
          No recording
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {screenShares.length > 0 && (
          <div className="mb-4 grid gap-3">
            {screenShares.map((participant) => (
              <button
                key={`screen-${participant.userId}`}
                type="button"
                onClick={() => setPinnedUserId(participant.userId)}
                onDoubleClick={(event) => void event.currentTarget.requestFullscreen()}
                className="relative aspect-video overflow-hidden rounded-xl border border-brand/30 bg-black text-left"
                aria-label={`Pin ${participant.displayName}'s screen share`}
              >
                <VideoTrack track={participant.screenTrack!} />
                {!participant.local && participant.screenAudioTrack && (
                  <AudioTrack track={participant.screenAudioTrack} />
                )}
                <span className="absolute bottom-2 left-2 rounded bg-black/65 px-2 py-1 text-[10px] text-white">
                  {participant.displayName} · Screen
                </span>
              </button>
            ))}
          </div>
        )}
        {pinned?.cameraTrack && (
          <div className="mb-4 aspect-video overflow-hidden rounded-xl border border-brand/40 bg-black">
            <VideoTrack track={pinned.cameraTrack} mirrored={pinned.local} />
          </div>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3">
          {session.participants.map((participant) => (
            <div
              key={participant.userId}
              className="text-left outline-none focus-visible:ring-2 focus-visible:ring-brand"
              onDoubleClick={() => setPinnedUserId(participant.userId)}
              onKeyDown={(event) => event.key === "Enter" && setPinnedUserId(participant.userId)}
              role="button"
              tabIndex={0}
              aria-label={`Participant ${participant.displayName}`}
            >
              <ParticipantTile participant={participant} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
