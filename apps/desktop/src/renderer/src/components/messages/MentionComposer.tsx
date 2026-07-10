import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChannelDTO, DisplayPresenceStatus, WorkspaceMemberDTO } from "@orrbit/shared";
import { isValidWorkspaceMember, resolveWorkspaceMemberName } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { composerInputClass } from "../../lib/fieldStyles.js";
import { Avatar } from "../ui/Avatar.js";
import { PresenceDot } from "../presence/PresenceDot.js";

export interface MentionComposerSubmit {
  content: string;
  mentionedUserIds: string[];
  mentionedChannelIds: string[];
}

export interface MentionComposerHandle {
  submit: () => void;
  insertAtCaret: (text: string) => void;
}

interface MentionComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (payload: MentionComposerSubmit) => void;
  placeholder: string;
  disabled?: boolean;
  members: WorkspaceMemberDTO[];
  channels: ChannelDTO[];
  rows?: number;
  className?: string;
  onKeyActivity?: () => void;
}

type Suggestion =
  | {
      kind: "user";
      id: string;
      label: string;
      subtitle: string;
      avatarUrl: string | null;
      presenceStatus?: DisplayPresenceStatus;
    }
  | { kind: "channel"; id: string; label: string; subtitle: string };

function getTrigger(
  value: string,
  cursor: number,
): { type: "user" | "channel"; query: string; start: number } | null {
  const before = value.slice(0, cursor);
  const match = /(?:^|\s)([@#])([\w-]*)$/.exec(before);
  if (!match || match.index === undefined) return null;
  const symbol = match[1];
  const query = match[2] ?? "";
  const start = before.length - query.length - 1;
  return {
    type: symbol === "@" ? "user" : "channel",
    query,
    start,
  };
}

function isValidChannel(channel: ChannelDTO | null | undefined): channel is ChannelDTO {
  return Boolean(channel?.id && channel.name);
}

export const MentionComposer = forwardRef<MentionComposerHandle, MentionComposerProps>(
  function MentionComposer(
    {
      value,
      onChange,
      onSubmit,
      placeholder,
      disabled,
      members,
      channels,
      rows = 1,
      className,
      onKeyActivity,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [cursor, setCursor] = useState(0);
    const [activeIndex, setActiveIndex] = useState(0);
    const [menuDismissed, setMenuDismissed] = useState(false);
    const [mentionedUserIds, setMentionedUserIds] = useState<string[]>([]);
    const [mentionedChannelIds, setMentionedChannelIds] = useState<string[]>([]);

    const trigger = menuDismissed ? null : getTrigger(value, cursor);

    const validMembers = useMemo(
      () => members.filter((member) => {
        if (!isValidWorkspaceMember(member)) {
          if (import.meta.env.DEV) {
            console.warn("[Orrbit] Skipping malformed workspace member in mention autocomplete", member);
          }
          return false;
        }
        return true;
      }),
      [members],
    );

    const validChannels = useMemo(
      () => channels.filter(isValidChannel),
      [channels],
    );

    const suggestions = useMemo((): Suggestion[] => {
      if (!trigger) return [];
      const query = trigger.query.toLowerCase();
      if (trigger.type === "user") {
        return validMembers
          .filter((member) => {
            const name = resolveWorkspaceMemberName(member).toLowerCase();
            const username = member.user.username?.toLowerCase() ?? "";
            return !query || name.includes(query) || username.includes(query);
          })
          .slice(0, 8)
          .map((member) => ({
            kind: "user" as const,
            id: member.user.id,
            label: resolveWorkspaceMemberName(member),
            subtitle: member.user.username ? `@${member.user.username}` : member.user.email,
            avatarUrl: member.user.avatarUrl,
            presenceStatus: member.presenceStatus,
          }));
      }
      return validChannels
        .filter((channel) => !query || channel.name.toLowerCase().includes(query))
        .slice(0, 8)
        .map((channel) => ({
          kind: "channel" as const,
          id: channel.id,
          label: `#${channel.name}`,
          subtitle: channel.type === "private" ? t("composer.privateChannel") : t("composer.publicChannel"),
        }));
    }, [trigger, validMembers, validChannels, t]);

    useEffect(() => {
      setActiveIndex(0);
      setMenuDismissed(false);
    }, [trigger?.query, trigger?.type]);

    const applySuggestion = (suggestion: Suggestion) => {
      if (!trigger || !textareaRef.current) return;
      const before = value.slice(0, trigger.start);
      const after = value.slice(cursor);
      const insertion =
        suggestion.kind === "user"
          ? `@${suggestion.label.replace(/^@/, "")} `
          : `#${suggestion.label.replace(/^#/, "")} `;
      const nextValue = `${before}${insertion}${after}`;
      onChange(nextValue);
      if (suggestion.kind === "user") {
        setMentionedUserIds((current) =>
          current.includes(suggestion.id) ? current : [...current, suggestion.id],
        );
      } else {
        setMentionedChannelIds((current) =>
          current.includes(suggestion.id) ? current : [...current, suggestion.id],
        );
      }
      const nextCursor = before.length + insertion.length;
      requestAnimationFrame(() => {
        textareaRef.current?.setSelectionRange(nextCursor, nextCursor);
        textareaRef.current?.focus();
        setCursor(nextCursor);
      });
    };

    const insertAtCaret = (text: string) => {
      const textarea = textareaRef.current;
      const start = textarea?.selectionStart ?? value.length;
      const end = textarea?.selectionEnd ?? value.length;
      const nextValue = `${value.slice(0, start)}${text}${value.slice(end)}`;
      onChange(nextValue);
      const nextCursor = start + text.length;
      requestAnimationFrame(() => {
        textarea?.focus();
        textarea?.setSelectionRange(nextCursor, nextCursor);
        setCursor(nextCursor);
      });
    };

    const submit = () => {
      const trimmed = value.trim();
      if (!trimmed || disabled) return;
      onSubmit({
        content: trimmed,
        mentionedUserIds,
        mentionedChannelIds,
      });
      setMentionedUserIds([]);
      setMentionedChannelIds([]);
    };

    useImperativeHandle(ref, () => ({ submit, insertAtCaret }), [
      value,
      disabled,
      mentionedUserIds,
      mentionedChannelIds,
      onSubmit,
      onChange,
    ]);

    const menuOpen = Boolean(trigger);

    return (
      <div className={cn("relative flex min-w-0 flex-1 items-center", className)}>
        <textarea
          ref={textareaRef}
          value={value}
          rows={rows}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => {
            onChange(event.target.value);
            setCursor(event.target.selectionStart ?? event.target.value.length);
            onKeyActivity?.();
          }}
          onClick={(event) =>
            setCursor((event.target as HTMLTextAreaElement).selectionStart ?? value.length)
          }
          onKeyUp={(event) =>
            setCursor((event.target as HTMLTextAreaElement).selectionStart ?? value.length)
          }
          onKeyDown={(event) => {
            if (menuOpen) {
              if (event.key === "ArrowDown" && suggestions.length > 0) {
                event.preventDefault();
                setActiveIndex((index) => (index + 1) % suggestions.length);
                return;
              }
              if (event.key === "ArrowUp" && suggestions.length > 0) {
                event.preventDefault();
                setActiveIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
                return;
              }
              if ((event.key === "Enter" || event.key === "Tab") && suggestions.length > 0) {
                event.preventDefault();
                const suggestion = suggestions[activeIndex];
                if (suggestion) applySuggestion(suggestion);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setMenuDismissed(true);
                return;
              }
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          className={composerInputClass}
        />

        {menuOpen && (
          <div className="absolute bottom-full left-0 z-20 mb-2 w-72 overflow-hidden rounded-md border border-border bg-bg-panel shadow-lg">
            <div className="border-b border-border px-3 py-2 text-[11px] uppercase tracking-wide text-content-faint">
              {trigger?.type === "user"
                ? t("composer.mentionUser")
                : t("composer.channelReference")}
            </div>
            {suggestions.length > 0 ? (
              <ul className="max-h-56 overflow-y-auto py-1">
                {suggestions.map((suggestion, index) => (
                  <li key={`${suggestion.kind}-${suggestion.id}`}>
                    <button
                      type="button"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        applySuggestion(suggestion);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 px-3 py-2 text-left text-sm",
                        index === activeIndex
                          ? "bg-bg-hover text-content"
                          : "text-content-muted hover:bg-bg-hover hover:text-content",
                      )}
                    >
                      {suggestion.kind === "user" ? (
                        <>
                          <Avatar name={suggestion.label} avatarUrl={suggestion.avatarUrl} size={24} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{suggestion.label}</span>
                            <span className="block truncate text-xs text-content-faint">
                              {suggestion.subtitle}
                            </span>
                          </span>
                          {suggestion.presenceStatus && (
                            <PresenceDot status={suggestion.presenceStatus} size={8} />
                          )}
                        </>
                      ) : (
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-brand">
                            {suggestion.label}
                          </span>
                          <span className="block truncate text-xs text-content-faint">
                            {suggestion.subtitle}
                          </span>
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-3 py-3 text-sm text-content-faint">
                {trigger?.query ? t("composer.noResults") : t("composer.typeToSearch")}
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
);
