import type { ConversationMessageDTO } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { Avatar } from "../ui/Avatar.js";

export function MessageBubble({
  message,
  outgoing,
}: {
  message: ConversationMessageDTO;
  outgoing: boolean;
}) {
  const note = message.type === "private_note";
  return (
    <article
      className={cn(
        "group flex items-end gap-2",
        outgoing && !note ? "flex-row-reverse" : "flex-row",
      )}
      aria-label={`${note ? "Private note" : outgoing ? "Outgoing reply" : "Incoming reply"} from ${message.author.displayName}`}
    >
      <Avatar name={message.author.displayName} avatarUrl={message.author.avatarUrl} size={26} />
      <div className={cn("max-w-[78%]", outgoing && !note && "text-right")}>
        <div className={cn("mb-1 flex items-center gap-1.5", outgoing && !note && "justify-end")}>
          <span className="text-[10px] font-semibold text-content">
            {message.author.displayName}
          </span>
          <time dateTime={message.createdAt} className="text-[9px] text-content-faint">
            {new Date(message.createdAt).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
          {message.isEdited && <span className="text-[9px] text-content-faint">edited</span>}
        </div>
        <div
          className={cn(
            "rounded-xl border px-3 py-2 text-left text-xs leading-5 shadow-sm",
            note
              ? "border-amber-500/35 bg-amber-500/10 text-amber-50"
              : outgoing
                ? "rounded-br-sm border-brand/40 bg-brand text-brand-fg"
                : "rounded-bl-sm border-border bg-bg-raised text-content-muted",
          )}
        >
          {note && (
            <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.14em] text-amber-300">
              Private note · internal only
            </div>
          )}
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    </article>
  );
}
