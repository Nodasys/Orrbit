import type { VoiceParticipantView } from "../../lib/voice-session-manager.js";
import { useVoiceStore } from "../../store/voice.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";

/** Discord-like “available but not watching” card — no blank video element. */
export function ScreenShareAvailableCard({ participant }: { participant: VoiceParticipantView }) {
  const watch = useVoiceStore((state) => state.watchScreenShare);
  const stopShare = useVoiceStore((state) => state.setScreenShare);
  const label = participant.local ? "You are sharing your screen" : `${participant.displayName} is sharing their screen`;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-brand/30 bg-bg-raised px-4 py-3">
      <Avatar name={participant.displayName} avatarUrl={participant.avatarUrl} size={36} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-content">{label}</p>
        <p className="text-[11px] text-content-muted">
          {participant.local
            ? participant.screenShareAudioAvailable
              ? "Live · includes system audio"
              : "Live"
            : "Live · Watch to load the stream"}
        </p>
      </div>
      <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-danger-fg">
        <Icon name="screen" size={11} />
        Live
      </span>
      {participant.local ? (
        <Button variant="ghost" onClick={() => void stopShare(false)}>
          Stop sharing
        </Button>
      ) : (
        <Button
          onClick={() => void watch(participant.userId)}
          disabled={participant.screenShareSubscribing}
        >
          {participant.screenShareSubscribing ? "Connecting…" : "Watch stream"}
        </Button>
      )}
    </div>
  );
}
