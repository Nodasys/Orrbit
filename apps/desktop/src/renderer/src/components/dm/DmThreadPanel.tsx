import type { DmMessageDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "../../store/auth.js";
import { useDmStore } from "../../store/dm.js";
import { usePanelWidth } from "../../store/panelWidths.js";
import { PanelResizeHandle } from "../layout/PanelResizeHandle.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { DmComposer } from "./DmComposer.js";
import { DmMessageItem } from "./DmMessageItem.js";

const EMPTY_REPLIES: DmMessageDTO[] = [];

export function DmThreadPanel() {
  const { t } = useTranslation();
  const activeThreadRootId = useDmStore((s) => s.activeThreadRootId);
  const rootMessage = useDmStore((s) => s.activeThreadRoot);
  const replies = useDmStore((s) =>
    activeThreadRootId
      ? (s.threadRepliesByRoot[activeThreadRootId] ?? EMPTY_REPLIES)
      : EMPTY_REPLIES,
  );
  const loading = useDmStore((s) => s.loadingThread);
  const closeThread = useDmStore((s) => s.closeThread);
  const conversationId = useDmStore((s) => s.activeConversationId);
  const currentUserId = useAuthStore((s) => s.user?.id);
  const sideWidth = usePanelWidth("dmSide");

  if (!activeThreadRootId || !conversationId) return null;

  return (
    <aside
      style={{ width: sideWidth }}
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border-subtle bg-bg-raised"
    >
      <PanelResizeHandle panel="dmSide" edge="left" />
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle px-3">
        <p className="truncate text-xs font-semibold text-content">{t("dm.thread")}</p>
        <button
          type="button"
          onClick={closeThread}
          className="rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          title={t("dm.closeThread")}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {loading && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {rootMessage && (
          <div className="mb-4 border-b border-border pb-3">
            <DmMessageItem message={rootMessage} conversationId={conversationId} inThread />
            <p className="mt-2 px-2 text-[11px] text-content-faint">
              {t("dm.threadReplies", {
                count: rootMessage.thread?.replyCount ?? replies.length,
              })}
            </p>
          </div>
        )}
        {replies.map((message) => (
          <DmMessageItem
            key={message.id}
            message={message}
            conversationId={conversationId}
            inThread
          />
        ))}
      </div>
      {rootMessage && currentUserId && (
        <div className="shrink-0 border-t border-border">
          <DmComposer conversationId={conversationId} threadRootId={activeThreadRootId} />
        </div>
      )}
    </aside>
  );
}
