import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { filesFromDataTransfer, isFileDrag } from "../lib/file-drag.js";
import { useChatStore } from "../store/chat.js";
import { ChatHeader } from "./ChatHeader.js";
import { MessageComposer } from "./MessageComposer.js";
import { MessageList } from "./MessageList.js";
import { ChannelForwardPicker } from "./messages/ChannelForwardPicker.js";
import { ChannelSelectionBar } from "./messages/ChannelSelectionBar.js";
import { ChannelFavoritesPanel, ChannelPinnedPanel } from "./messages/ChannelSidePanels.js";
import { TypingIndicator } from "./TypingIndicator.js";
import { Icon } from "./ui/Icons.js";
import { VoiceChannelView } from "./voice/VoiceChannelView.js";

export function ChatArea() {
  const { t } = useTranslation();
  const channels = useChatStore((s) => s.channels);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const selectionMode = useChatStore((s) => s.selectionMode);
  const channel = channels.find((c) => c.id === activeChannelId) ?? null;
  const [dragOver, setDragOver] = useState(false);
  const [incomingFiles, setIncomingFiles] = useState<File[] | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    dragDepth.current = 0;
    setDragOver(false);
    setIncomingFiles(null);
  }, []);

  if (!channel) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-bg-panel text-content-muted">
        <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-bg-raised text-brand">
          <Icon name="hash" size={18} />
        </div>
        <p className="text-sm">Select a channel to start collaborating.</p>
      </div>
    );
  }

  if (channel.kind !== "TEXT") return <VoiceChannelView channel={channel} />;

  const onDragEnter = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current += 1;
    setDragOver(true);
  };

  const onDragOver = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  };

  const onDragLeave = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  };

  const onDrop = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDragOver(false);
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length) setIncomingFiles(files);
  };

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg-panel"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <ChatHeader channel={channel} />
      <ChannelPinnedPanel channelId={channel.id} />
      <ChannelFavoritesPanel />
      <MessageList channelId={channel.id} />
      <TypingIndicator channelId={channel.id} />
      {selectionMode && <ChannelSelectionBar channelId={channel.id} />}
      <div className="shrink-0">
        <MessageComposer
          channelId={channel.id}
          channelName={channel.name}
          incomingFiles={incomingFiles}
          onIncomingFilesConsumed={() => setIncomingFiles(null)}
        />
      </div>
      <ChannelForwardPicker />
      {dragOver && (
        <div
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-bg-panel/80 backdrop-blur-[2px]"
          aria-hidden
        >
          <div className="flex max-w-sm flex-col items-center gap-2 rounded-xl border-2 border-dashed border-brand/60 bg-bg-raised px-8 py-6 text-center shadow-lg">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand/10 text-brand">
              <Icon name="plus" size={20} />
            </div>
            <p className="text-sm font-semibold text-content">{t("dm.dropFilesTitle")}</p>
            <p className="text-xs text-content-faint">{t("dm.dropFilesHint")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
