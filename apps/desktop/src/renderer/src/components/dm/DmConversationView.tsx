import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { visibleDmPresence } from "../../lib/dm-presence.js";
import { filesFromDataTransfer, isFileDrag } from "../../lib/file-drag.js";
import { formatDmTypingLabel } from "../../lib/dm-group-helpers.js";
import { type DmTypingUser, dmConversationTitle, useDmStore } from "../../store/dm.js";
import { useDisplayPresence } from "../../store/presence.js";
import { useVoiceStore } from "../../store/voice.js";
import { ConversationContentPanel } from "../discovery/ConversationContentPanel.js";
import { PresenceDot, presenceLabelKey } from "../presence/PresenceDot.js";
import { ProfileTrigger } from "../profile/ProfileTrigger.js";
import { ConversationSecurityStatus } from "../security/ConversationSecurityStatus.js";
import { Avatar } from "../ui/Avatar.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { VoiceRoomContent } from "../voice/VoiceChannelView.js";
import { DmComposer } from "./DmComposer.js";
import { DmForwardPicker } from "./DmForwardPicker.js";
import { DmMessageList } from "./DmMessageList.js";
import { DmSelectionBar } from "./DmSelectionBar.js";
import { DmFavoritesPanel, DmPinnedPanel } from "./DmSidePanels.js";
import { DmThreadPanel } from "./DmThreadPanel.js";
import { GroupCompositeAvatar } from "./GroupCompositeAvatar.js";
import { GroupDetailsPanel } from "./GroupDetailsPanel.js";

const EMPTY_TYPING: DmTypingUser[] = [];

export function DmConversationView() {
  const { t } = useTranslation();
  const activeConversationId = useDmStore((s) => s.activeConversationId);
  const activeDetail = useDmStore((s) => s.activeDetail);
  const livePeerStatus = useDisplayPresence(
    activeDetail?.type === "DIRECT" ? activeDetail.peer?.id : null,
    visibleDmPresence(activeDetail?.peer?.presenceStatus ?? null) ?? "offline",
  );
  const typingUsers = useDmStore((s) =>
    activeConversationId
      ? (s.typingByConversation[activeConversationId] ?? EMPTY_TYPING)
      : EMPTY_TYPING,
  );
  const loadingMessages = useDmStore((s) => s.loadingMessages);
  const canSend = useDmStore((s) => s.activeDetail?.canSend !== false);
  const selectionMode = useDmStore((s) => s.selectionMode);
  const activeThreadRootId = useDmStore((s) => s.activeThreadRootId);
  const setPinnedPanelOpen = useDmStore((s) => s.setPinnedPanelOpen);
  const setFavoritesPanelOpen = useDmStore((s) => s.setFavoritesPanelOpen);
  const setContentPanelOpen = useDmStore((s) => s.setContentPanelOpen);
  const groupDetailsOpen = useDmStore((s) => s.groupDetailsOpen);
  const setGroupDetailsOpen = useDmStore((s) => s.setGroupDetailsOpen);
  const startCall = useVoiceStore((s) => s.startCall);
  const joinCall = useVoiceStore((s) => s.joinCall);
  const activeCall = useVoiceStore((s) => s.activeCall);
  const voiceSession = useVoiceStore((s) => s.session);
  const loadConversationCall = useVoiceStore((s) => s.loadConversationCall);
  const [dragOver, setDragOver] = useState(false);
  const [incomingFiles, setIncomingFiles] = useState<File[] | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    dragDepth.current = 0;
    setDragOver(false);
    setIncomingFiles(null);
  }, []);

  useEffect(() => {
    if (activeConversationId) void loadConversationCall(activeConversationId);
  }, [activeConversationId, loadConversationCall]);

  if (!activeConversationId) {
    return (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center bg-bg-panel px-8 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-bg-raised text-brand">
          <Icon name="message" size={20} />
        </div>
        <h2 className="text-sm font-semibold text-content">{t("dm.emptyTitle")}</h2>
        <p className="mt-1 max-w-xs text-xs leading-5 text-content-faint">{t("dm.emptyHint")}</p>
      </main>
    );
  }

  if (loadingMessages && !activeDetail) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-bg-panel">
        <div className="flex items-center gap-2 text-xs text-content-muted">
          <Spinner /> {t("dm.loading")}
        </div>
      </main>
    );
  }

  const title = dmConversationTitle(activeDetail);
  const isGroup = activeDetail?.type === "GROUP";
  const peerId = activeDetail?.type === "DIRECT" ? (activeDetail.peer?.id ?? null) : null;
  const peerStatus = activeDetail?.type === "DIRECT" ? livePeerStatus : null;
  const openGroupDetails = () => setGroupDetailsOpen(true);
  const subtitle =
    activeDetail?.type === "GROUP"
      ? t("dm.memberCount", { count: activeDetail.memberCount })
      : peerStatus
        ? [t(presenceLabelKey(peerStatus)), activeDetail?.peer?.customStatus]
            .filter(Boolean)
            .join(" · ")
        : t("dm.statusHidden");

  const onDragEnter = (event: React.DragEvent) => {
    if (!canSend || !isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current += 1;
    setDragOver(true);
  };

  const onDragOver = (event: React.DragEvent) => {
    if (!canSend || !isFileDrag(event)) return;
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
    if (!canSend) return;
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length) setIncomingFiles(files);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <main
        className="relative flex min-w-0 flex-1 flex-col bg-bg-panel"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <header className="flex h-11 shrink-0 items-center gap-2.5 border-b border-border px-4">
          {isGroup ? (
            <button
              type="button"
              onClick={openGroupDetails}
              aria-label={t("dm.group.details.open")}
              className="rounded-full"
            >
              <GroupCompositeAvatar
                name={title}
                iconUrl={activeDetail?.iconUrl}
                memberPreviews={activeDetail?.memberPreviews}
                size={28}
              />
            </button>
          ) : (
            <ProfileTrigger
              userId={peerId}
              aria-label={t("profile.openUser", { name: title, defaultValue: "View {{name}}" })}
              className="rounded-full"
            >
              <Avatar
                name={title}
                avatarUrl={activeDetail?.peer?.avatarUrl ?? activeDetail?.iconUrl}
                size={28}
                status={peerStatus ?? undefined}
              />
            </ProfileTrigger>
          )}
          <div className="min-w-0 flex-1">
            {isGroup ? (
              <button
                type="button"
                onClick={openGroupDetails}
                className="block max-w-full text-left"
              >
                <h2 className="truncate text-xs font-semibold text-content hover:underline">
                  {title}
                </h2>
              </button>
            ) : (
              <ProfileTrigger
                userId={peerId}
                aria-label={t("profile.openUser", { name: title, defaultValue: "View {{name}}" })}
                className="block max-w-full"
              >
                <h2 className="truncate text-xs font-semibold text-content hover:underline">
                  {title}
                </h2>
              </ProfileTrigger>
            )}
            {subtitle && (
              <p className="flex items-center gap-1.5 truncate text-[10px] text-content-faint">
                {activeDetail?.type === "DIRECT" && (
                  <PresenceDot
                    status={peerStatus ?? "offline"}
                    size={7}
                    title={peerStatus ? t(presenceLabelKey(peerStatus)) : t("dm.statusHidden")}
                  />
                )}
                <span className="truncate">{subtitle}</span>
              </p>
            )}
          </div>
          {activeDetail?.securityMode && (
            <ConversationSecurityStatus mode={activeDetail.securityMode} compact />
          )}
          {activeCall?.conversationId === activeConversationId && activeCall.status !== "ENDED" ? (
            <button
              type="button"
              title="Join active call"
              aria-label="Join active call"
              onClick={() => void joinCall(activeCall, title)}
              className="rounded-md bg-brand/15 p-1.5 text-brand hover:bg-brand/25"
            >
              <Icon name="phone" size={15} />
            </button>
          ) : (
            <>
              <button
                type="button"
                title="Start voice call"
                aria-label="Start voice call"
                onClick={() => void startCall(activeConversationId, "VOICE", title)}
                className="rounded-md p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
              >
                <Icon name="phone" size={15} />
              </button>
              <button
                type="button"
                title="Start video call"
                aria-label="Start video call"
                onClick={() => void startCall(activeConversationId, "VIDEO", title)}
                className="rounded-md p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
              >
                <Icon name="video" size={15} />
              </button>
            </>
          )}
          {isGroup && (
            <button
              type="button"
              className="rounded-md px-2 py-1 text-[11px] text-content-faint hover:bg-bg-hover hover:text-content"
              onClick={openGroupDetails}
            >
              {t("dm.group.details.membersButton")}
            </button>
          )}
          <button
            type="button"
            className="rounded-md px-2 py-1 text-[11px] text-content-faint hover:bg-bg-hover hover:text-content"
            onClick={() => setPinnedPanelOpen(true)}
          >
            {t("dm.pins")}
          </button>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-[11px] text-content-faint hover:bg-bg-hover hover:text-content"
            onClick={() => setFavoritesPanelOpen(true)}
          >
            {t("dm.favorites")}
          </button>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-[11px] text-content-faint hover:bg-bg-hover hover:text-content"
            onClick={() => setContentPanelOpen(true)}
          >
            {t("discovery.content", { defaultValue: "Media" })}
          </button>
        </header>
        {voiceSession.scope === "dm" && voiceSession.callId === activeCall?.id ? (
          <VoiceRoomContent title={title} />
        ) : (
          <>
            <DmPinnedPanel conversationId={activeConversationId} />
            <DmFavoritesPanel />
            <ConversationContentPanel conversationId={activeConversationId} />
            <DmMessageList conversationId={activeConversationId} />
            {typingUsers.length > 0 && (
              <p className="px-4 pb-1 text-[11px] text-content-faint">
                {formatDmTypingLabel(typingUsers, t)}
              </p>
            )}
            {selectionMode && <DmSelectionBar conversationId={activeConversationId} />}
            <DmComposer
              conversationId={activeConversationId}
              incomingFiles={incomingFiles}
              onIncomingFilesConsumed={() => setIncomingFiles(null)}
            />
          </>
        )}

        {dragOver && canSend && (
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
      </main>
      {activeThreadRootId && <DmThreadPanel />}
      {groupDetailsOpen && isGroup && <GroupDetailsPanel />}
      <DmForwardPicker />
    </div>
  );
}
