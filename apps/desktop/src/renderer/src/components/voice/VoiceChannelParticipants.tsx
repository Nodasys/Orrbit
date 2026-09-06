import type { VoicePresenceParticipantDTO } from "@orrbit/shared";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "../../lib/cn.js";
import { orderVoiceParticipants } from "../../lib/voice-presence.js";
import { useAuthStore } from "../../store/auth.js";
import { useVoiceStore } from "../../store/voice.js";
import { ProfileTrigger } from "../profile/ProfileTrigger.js";
import { Avatar } from "../ui/Avatar.js";
import { Icon, type IconName } from "../ui/Icons.js";

const PREVIEW_LIMIT = 8;
const COLLAPSE_KEY = "orrbit.voice.sidebar.collapsed";

function readCollapsed(workspaceId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${COLLAPSE_KEY}.${workspaceId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function writeCollapsed(workspaceId: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`${COLLAPSE_KEY}.${workspaceId}`, JSON.stringify([...ids]));
  } catch {
    // ignore quota / private mode
  }
}

interface VoiceChannelParticipantsProps {
  channelId: string;
  channelName: string;
  workspaceId: string | null;
}

export const VoiceChannelParticipants = memo(function VoiceChannelParticipants({
  channelId,
  channelName,
  workspaceId,
}: VoiceChannelParticipantsProps) {
  const presence = useVoiceStore((state) => state.presenceByChannel[channelId]);
  const session = useVoiceStore((state) => state.session);
  const currentUserId = useAuthStore((state) => state.user?.id);
  const [expandedOverflow, setExpandedOverflow] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState(() =>
    workspaceId ? readCollapsed(workspaceId) : new Set<string>(),
  );

  useEffect(() => {
    setCollapsedIds(workspaceId ? readCollapsed(workspaceId) : new Set());
    setExpandedOverflow(false);
  }, [workspaceId]);

  const participants = useMemo(() => {
    const base = presence?.participants ?? [];
    if (!base.length) return [];
    const withLocal = overlayLocalSession(base, session, channelId, currentUserId);
    return orderVoiceParticipants(withLocal, currentUserId);
  }, [presence?.participants, session, channelId, currentUserId]);

  const collapsed = collapsedIds.has(channelId);
  const toggleCollapsed = useCallback(() => {
    if (!workspaceId) return;
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(channelId)) next.delete(channelId);
      else next.add(channelId);
      writeCollapsed(workspaceId, next);
      return next;
    });
  }, [channelId, workspaceId]);

  if (participants.length === 0) return null;

  const visible = expandedOverflow ? participants : participants.slice(0, PREVIEW_LIMIT);
  const overflow = participants.length - visible.length;

  return (
    <div className="mb-0.5 ml-2 border-l border-border/60 pl-2">
      <div className="flex items-center gap-1 px-1">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            toggleCollapsed();
          }}
          className="rounded p-0.5 text-content-faint hover:bg-bg-hover hover:text-content"
          aria-expanded={!collapsed}
          aria-label={
            collapsed
              ? `Expand ${channelName} participants`
              : `Collapse ${channelName} participants`
          }
          title={collapsed ? "Expand participants" : "Collapse participants"}
        >
          <Icon
            name="chevron"
            size={11}
            className={cn(
              "transition-transform motion-reduce:transition-none",
              collapsed ? "" : "rotate-90",
            )}
          />
        </button>
        {collapsed && <span className="text-[10px] text-content-faint">{participants.length}</span>}
      </div>
      {!collapsed && (
        <ul className="space-y-0.5" aria-label={`${channelName} voice participants`}>
          {visible.map((participant) => (
            <VoiceParticipantRow key={participant.userId} participant={participant} />
          ))}
          {overflow > 0 && (
            <li>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setExpandedOverflow(true);
                }}
                className="w-full rounded px-1.5 py-0.5 text-left text-[10px] text-content-faint hover:bg-bg-hover hover:text-content"
              >
                +{overflow} more
              </button>
            </li>
          )}
          {expandedOverflow && participants.length > PREVIEW_LIMIT && (
            <li>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setExpandedOverflow(false);
                }}
                className="w-full rounded px-1.5 py-0.5 text-left text-[10px] text-content-faint hover:bg-bg-hover hover:text-content"
              >
                Show less
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
});

const VoiceParticipantRow = memo(function VoiceParticipantRow({
  participant,
}: {
  participant: VoicePresenceParticipantDTO;
}) {
  const label = participant.displayName || participant.username || "Member";
  const muted = !participant.microphonePublished || participant.serverMuted;
  const deafened = participant.selfDeafened || participant.serverDeafened;

  return (
    <li>
      <ProfileTrigger
        userId={participant.userId}
        aria-label={`${label} profile`}
        className="flex h-6 w-full items-center gap-1.5 rounded px-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
      >
        <span
          className={cn(
            "relative shrink-0 rounded-md",
            participant.speaking && "ring-2 ring-brand/70 ring-offset-1 ring-offset-bg-sidebar",
          )}
        >
          <Avatar name={label} avatarUrl={participant.avatarUrl} size={16} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px]">{label}</span>
        <span className="flex shrink-0 items-center gap-0.5">
          {deafened && (
            <StatusIcon
              name="headphones"
              label={participant.serverDeafened ? "Deafened by a moderator" : "Deafened"}
            />
          )}
          {muted && !deafened && (
            <StatusIcon
              name="micOff"
              label={participant.serverMuted ? "Muted by a moderator" : "Microphone muted"}
            />
          )}
          {participant.cameraPublished && <StatusIcon name="video" label="Camera on" />}
          {participant.screenSharePublished && (
            <StatusIcon name="screen" label="Sharing their screen" />
          )}
        </span>
      </ProfileTrigger>
    </li>
  );
});

function StatusIcon({ name, label }: { name: IconName; label: string }) {
  return (
    <span title={label} aria-label={label} className="text-content-faint">
      <Icon name={name} size={11} />
    </span>
  );
}

function overlayLocalSession(
  participants: VoicePresenceParticipantDTO[],
  session: ReturnType<typeof useVoiceStore.getState>["session"],
  channelId: string,
  currentUserId: string | null | undefined,
): VoicePresenceParticipantDTO[] {
  if (!currentUserId || session.channelId !== channelId || session.state === "disconnected") {
    return participants;
  }
  const local = session.participants.find((participant) => participant.local);
  if (!local) return participants;
  return participants.map((participant) => {
    if (participant.userId !== currentUserId) return participant;
    return {
      ...participant,
      microphonePublished: local.microphoneEnabled && !session.selfMuted && !session.serverMuted,
      selfDeafened: session.selfDeafened,
      cameraPublished: local.cameraEnabled,
      screenSharePublished: local.screenShareAvailable,
      screenShareAudioPublished: local.screenShareAudioAvailable,
      speaking: local.speaking,
      serverMuted: session.serverMuted,
      serverDeafened: session.serverDeafened,
    };
  });
}
