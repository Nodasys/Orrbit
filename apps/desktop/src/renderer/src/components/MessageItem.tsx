import { useState } from "react";
import type { MessageDTO } from "@orrbit/shared";
import { Avatar } from "./ui/Avatar.js";
import { Button } from "./ui/Button.js";
import { useChatStore } from "../store/chat.js";

interface MessageItemProps {
  message: MessageDTO;
  showHeader: boolean;
  isOwn: boolean;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function MessageItem({ message, showHeader, isOwn }: MessageItemProps) {
  const editMessage = useChatStore((s) => s.editMessage);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const getMemberDisplayName = useChatStore((s) => s.getMemberDisplayName);
  const authorName = getMemberDisplayName(message.author.id, message.author.displayName);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);

  const submitEdit = async () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== message.content) {
      await editMessage(message.id, trimmed);
    }
    setEditing(false);
  };

  return (
    <div className="group relative flex gap-3 px-4 py-0.5 hover:bg-bg-raised/60">
      <div className="w-9 shrink-0">
        {showHeader ? (
          <Avatar name={authorName} avatarUrl={message.author.avatarUrl} size={36} />
        ) : (
          <span className="hidden text-[10px] leading-6 text-content-faint group-hover:block">
            {formatTime(message.createdAt)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        {showHeader && (
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-content">
              {authorName}
            </span>
            <span className="text-xs text-content-faint">{formatTime(message.createdAt)}</span>
          </div>
        )}

        {editing ? (
          <div className="mt-1 flex flex-col gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              autoFocus
              className="w-full resize-none rounded-md border border-border bg-bg-raised px-3 py-2 text-sm text-content focus:border-brand focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitEdit();
                }
                if (e.key === "Escape") setEditing(false);
              }}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void submitEdit()}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm text-content-muted">
            {message.content}
            {message.isEdited && (
              <span className="ml-1 text-xs text-content-faint">(edited)</span>
            )}
          </p>
        )}
      </div>

      {isOwn && !editing && (
        <div className="absolute right-3 top-0 hidden gap-1 rounded-md border border-border bg-bg-panel p-0.5 group-hover:flex">
          <button
            onClick={() => {
              setDraft(message.content);
              setEditing(true);
            }}
            className="rounded px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content"
          >
            Edit
          </button>
          <button
            onClick={() => void deleteMessage(message.id)}
            className="rounded px-2 py-1 text-xs text-danger hover:bg-danger/10"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
