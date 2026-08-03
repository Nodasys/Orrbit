import { useTranslation } from "react-i18next";
import { useAuthStore } from "../../store/auth.js";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { ChatArea } from "../ChatArea.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { Composer } from "./Composer.js";
import { ConversationHeader } from "./ConversationHeader.js";
import { MessageBubble } from "./MessageBubble.js";

export function ConversationView() {
  const { t } = useTranslation();
  const selection = useUiStore((state) => state.activeSelection);
  const conversation = useConversationStore((state) => state.selectedConversation);
  const messages = useConversationStore((state) => state.messages);
  const loadingDetails = useConversationStore((state) => state.loadingDetails);
  const loadingOlder = useConversationStore((state) => state.loadingOlderMessages);
  const messagesHasMore = useConversationStore((state) => state.messagesHasMore);
  const loadOlder = useConversationStore((state) => state.loadOlderMessages);
  const error = useConversationStore((state) => state.error);
  const sending = useConversationStore((state) => state.sendingMessage);
  const sendReply = useConversationStore((state) => state.sendReply);
  const sendPrivateNote = useConversationStore((state) => state.sendPrivateNote);
  const typingStart = useConversationStore((state) => state.typingStart);
  const typingStop = useConversationStore((state) => state.typingStop);
  const typingUsers = useConversationStore((state) => state.typingUsers);
  const currentUserId = useAuthStore((state) => state.user?.id);

  if (selection?.kind === "channel") {
    return <ChatArea />;
  }

  if (!selection) {
    return (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center bg-bg-panel px-8 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-bg-raised text-brand">
          <Icon name="spark" size={20} />
        </div>
        <h2 className="text-sm font-semibold text-content">{t("conversations.workspaceTitle")}</h2>
        <p className="mt-1 max-w-xs text-xs leading-5 text-content-faint">
          {t("conversations.workspaceHint")}
        </p>
      </main>
    );
  }

  if (loadingDetails && !conversation) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-bg-panel">
        <div className="flex items-center gap-2 text-xs text-content-muted">
          <Spinner /> {t("conversations.loading")}
        </div>
      </main>
    );
  }

  if (!conversation) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-bg-panel px-8 text-center">
        <div>
          <p className="text-sm font-medium text-content">{t("conversations.unavailable")}</p>
          <p className="mt-1 text-xs text-content-faint">
            {error ?? t("conversations.selectAnother")}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-bg-panel">
      <ConversationHeader conversation={conversation} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messagesHasMore && (
          <button
            disabled={loadingOlder}
            onClick={() => void loadOlder()}
            className="mx-auto mb-4 flex h-7 items-center gap-2 rounded-md border border-border px-3 text-[11px] text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-60"
          >
            {loadingOlder && <Spinner className="h-3 w-3" />}
            {t("conversations.loadEarlier")}
          </button>
        )}
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <Icon name="message" size={22} className="text-content-faint" />
            <p className="mt-2 text-xs font-medium text-content">{t("conversations.noMessages")}</p>
            <p className="mt-1 text-[11px] text-content-faint">
              {t("conversations.noMessagesHint")}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                outgoing={message.author.id === currentUserId}
              />
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border px-4 py-3">
        {typingUsers.length > 0 && (
          <p className="mx-auto mb-1.5 max-w-3xl text-[10px] text-content-faint">
            {t("conversations.typing", {
              names: typingUsers.map((user) => user.displayName).join(", "),
            })}
          </p>
        )}
        <div className="mx-auto max-w-3xl">
          <Composer
            sending={sending}
            disabled={conversation.status === "archived"}
            onTypingStart={typingStart}
            onTypingStop={typingStop}
            onSend={async (type, content) =>
              Boolean(await (type === "reply" ? sendReply(content) : sendPrivateNote(content)))
            }
          />
        </div>
      </div>
    </main>
  );
}
