import { useEffect, useMemo, useState } from "react";
import { cn } from "../lib/cn.js";
import { useChatStore } from "../store/chat.js";
import { useVoiceStore } from "../store/voice.js";
import { CreateChannelModal } from "./modals/CreateChannelModal.js";
import { UserStatusBar } from "./UserStatusBar.js";
import { Avatar } from "./ui/Avatar.js";
import { ChannelIcon } from "./ui/ChannelIcon.js";
import { Spinner } from "./ui/Spinner.js";

export function ChannelSidebar() {
  const workspaces = useChatStore((s) => s.workspaces);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const channels = useChatStore((s) => s.channels);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const selectChannel = useChatStore((s) => s.selectChannel);
  const loadingChannels = useChatStore((s) => s.loadingChannels);
  const presenceByChannel = useVoiceStore((s) => s.presenceByChannel);
  const refreshPresence = useVoiceStore((s) => s.refreshPresence);
  const [createOpen, setCreateOpen] = useState(false);

  const workspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId],
  );
  const voiceChannelIds = useMemo(
    () => channels.filter((channel) => channel.kind !== "TEXT").map((channel) => channel.id),
    [channels],
  );

  useEffect(() => {
    void refreshPresence(voiceChannelIds);
  }, [refreshPresence, voiceChannelIds]);

  return (
    <div className="flex h-full w-60 flex-col border-r border-border bg-bg-sidebar">
      <div className="app-drag flex h-12 items-center border-b border-border px-4">
        <h1 className="truncate text-sm font-semibold text-content">
          {workspace?.name ?? "Orrbit"}
        </h1>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3">
        <div className="mb-1 flex items-center justify-between px-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-content-faint">
            Channels
          </span>
          <button
            onClick={() => setCreateOpen(true)}
            title="Create channel"
            className="flex h-5 w-5 items-center justify-center rounded text-content-muted hover:bg-bg-hover hover:text-content"
          >
            +
          </button>
        </div>

        {loadingChannels ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : channels.length === 0 ? (
          <p className="px-2 py-4 text-sm text-content-faint">No channels yet.</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {channels.map((channel) => {
              const active = channel.id === activeChannelId;
              return (
                <li key={channel.id}>
                  <button
                    onClick={() => void selectChannel(channel.id)}
                    title={
                      channel.type === "private"
                        ? "Private channel: membership restricted, server-readable"
                        : undefined
                    }
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                      active
                        ? "bg-selected text-selected-fg"
                        : "text-content-muted hover:bg-bg-hover hover:text-content",
                    )}
                  >
                    <ChannelIcon
                      kind={channel.kind}
                      type={channel.type}
                      className={cn(active ? "text-selected-fg" : "text-content-faint")}
                    />
                    <span className="truncate">{channel.name}</span>
                    {channel.type === "private" && (
                      <span className="ml-auto text-[9px] uppercase text-content-faint">
                        Private
                      </span>
                    )}
                  </button>
                  {channel.kind !== "TEXT" &&
                    (presenceByChannel[channel.id]?.participants.length ?? 0) > 0 && (
                      <ul
                        className="ml-5 mt-0.5 space-y-0.5"
                        aria-label={`${channel.name} participants`}
                      >
                        {presenceByChannel[channel.id]!.participants.map((participant) => (
                          <li
                            key={participant.userId}
                            className="flex items-center gap-1.5 rounded px-1.5 py-1 text-[10px] text-content-faint"
                          >
                            <Avatar
                              name={participant.displayName}
                              avatarUrl={participant.avatarUrl}
                              size={16}
                            />
                            <span className="truncate">{participant.displayName}</span>
                            {participant.speaking && <span aria-label="Speaking">◉</span>}
                            {participant.cameraPublished && <span aria-label="Camera on">▣</span>}
                            {participant.screenSharePublished && (
                              <span aria-label="Screen sharing">▤</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <UserStatusBar />

      <CreateChannelModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
