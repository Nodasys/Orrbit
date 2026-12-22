import type { ChannelDTO, DisplayPresenceStatus, WorkspaceMemberDTO } from "@orrbit/shared";
import {
  applySpoilerRanges,
  isValidWorkspaceMember,
  resolveWorkspaceMemberName,
} from "@orrbit/shared";
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  COMPOSER_COMMAND_EVENT,
  type ComposerCommandName,
  wrapMarkdown,
} from "../../commands/composer-bridge.js";
import { cn } from "../../lib/cn.js";
import { composerInputClass } from "../../lib/fieldStyles.js";
import { PresenceDot } from "../presence/PresenceDot.js";
import { Avatar } from "../ui/Avatar.js";
import { Icon } from "../ui/Icons.js";

type SpoilerRange = { id: string; start: number; end: number; text: string };

function remapSpoilerRanges(ranges: SpoilerRange[], nextValue: string): SpoilerRange[] {
  return ranges.flatMap((range) => {
    if (nextValue.slice(range.start, range.end) === range.text) return [range];
    const nearby = nextValue.indexOf(range.text, Math.max(0, range.start - 32));
    if (nearby !== -1) {
      return [{ ...range, start: nearby, end: nearby + range.text.length }];
    }
    const anywhere = nextValue.indexOf(range.text);
    if (anywhere === -1) return [];
    return [{ ...range, start: anywhere, end: anywhere + range.text.length }];
  });
}

export interface MentionComposerSubmit {
  content: string;
  mentionedUserIds: string[];
  mentionedChannelIds: string[];
}

export interface MentionComposerHandle {
  submit: () => void;
  insertAtCaret: (text: string) => void;
  wrapSelectionAsSpoiler: () => void;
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
    const listId = useId();
    const cachedSelection = useRef({ start: 0, end: 0 });
    const [cursor, setCursor] = useState(0);
    const [activeIndex, setActiveIndex] = useState(0);
    const [menuDismissed, setMenuDismissed] = useState(false);
    const [mentionedUserIds, setMentionedUserIds] = useState<string[]>([]);
    const [mentionedChannelIds, setMentionedChannelIds] = useState<string[]>([]);
    const [spoilerRanges, setSpoilerRanges] = useState<SpoilerRange[]>([]);

    const trigger = menuDismissed ? null : getTrigger(value, cursor);

    const validMembers = useMemo(
      () =>
        members.filter((member) => {
          if (!isValidWorkspaceMember(member)) {
            if (import.meta.env.DEV) {
              console.warn(
                "[Orrbit] Skipping malformed workspace member in mention autocomplete",
                member,
              );
            }
            return false;
          }
          return true;
        }),
      [members],
    );

    const validChannels = useMemo(() => channels.filter(isValidChannel), [channels]);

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
          label:
            channel.kind === "VOICE"
              ? `[Voice] ${channel.name}`
              : channel.kind === "STAGE"
                ? `[Stage] ${channel.name}`
                : `#${channel.name}`,
          subtitle:
            channel.type === "private" ? t("composer.privateChannel") : t("composer.publicChannel"),
        }));
    }, [trigger, validMembers, validChannels, t]);

    useEffect(() => {
      setActiveIndex(0);
      setMenuDismissed(false);
    }, []);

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

    const wrapSelectionAsSpoiler = () => {
      const textarea = textareaRef.current;
      let start = textarea?.selectionStart ?? cachedSelection.current.start;
      let end = textarea?.selectionEnd ?? cachedSelection.current.end;
      // Prefer last known selection if the button click collapsed the caret.
      if (start === end && cachedSelection.current.start !== cachedSelection.current.end) {
        start = cachedSelection.current.start;
        end = cachedSelection.current.end;
      }
      // No selection → spoiler the whole non-empty message.
      if (start === end) {
        if (!value.trim()) return;
        start = 0;
        end = value.length;
      }
      const text = value.slice(start, end);
      if (!text.trim()) return;
      setSpoilerRanges((prev) => {
        const withoutOverlap = prev.filter((range) => range.end <= start || range.start >= end);
        return [...withoutOverlap, { id: crypto.randomUUID(), start, end, text }];
      });
      requestAnimationFrame(() => {
        textarea?.focus();
        textarea?.setSelectionRange(end, end);
        setCursor(end);
      });
    };

    const submit = () => {
      if (disabled) return;
      onSubmit({
        content: applySpoilerRanges(value, spoilerRanges).trim(),
        mentionedUserIds,
        mentionedChannelIds,
      });
      setMentionedUserIds([]);
      setMentionedChannelIds([]);
      setSpoilerRanges([]);
    };

    useImperativeHandle(ref, () => ({ submit, insertAtCaret, wrapSelectionAsSpoiler }), [
      submit,
      wrapSelectionAsSpoiler,
      insertAtCaret,
    ]);

    useEffect(() => {
      const onCommand = (event: Event) => {
        const textarea = textareaRef.current;
        if (!textarea || document.activeElement !== textarea) return;
        const name = (event as CustomEvent<{ name: ComposerCommandName }>).detail?.name;
        if (!name) return;
        if (name === "send") {
          submit();
          return;
        }
        if (name === "editLastOwn" && value.trim().length === 0) {
          window.dispatchEvent(new CustomEvent("orrbit:composer-edit-last-own"));
          return;
        }
        const wraps: Partial<Record<ComposerCommandName, [string, string?]>> = {
          formatBold: ["**"],
          formatItalic: ["*"],
          formatUnderline: ["__"],
          formatStrike: ["~~"],
          formatCode: ["`"],
          formatCodeBlock: ["```\n", "\n```"],
          formatQuote: ["> ", ""],
          formatOrderedList: ["1. ", ""],
          formatBulletList: ["- ", ""],
        };
        const wrap = wraps[name];
        if (!wrap) return;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? 0;
        const next = wrapMarkdown(value, start, end, wrap[0]!, wrap[1]);
        onChange(next.value);
        requestAnimationFrame(() => {
          textarea.focus();
          textarea.setSelectionRange(next.selectionStart, next.selectionEnd);
        });
      };
      window.addEventListener(COMPOSER_COMMAND_EVENT, onCommand);
      return () => window.removeEventListener(COMPOSER_COMMAND_EVENT, onCommand);
    }, [value, onChange, submit]);

    const menuOpen = Boolean(trigger);

    return (
      <div className={cn("relative flex min-w-0 flex-1 flex-col", className)}>
        {spoilerRanges.length > 0 && (
          <div className="mb-1 flex flex-wrap gap-1">
            {spoilerRanges.map((range) => (
              <span
                key={range.id}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-bg-raised px-2 py-0.5 text-[11px] text-content-muted"
              >
                <Icon name="eyeOff" size={12} className="shrink-0 text-content-faint" />
                <span className="truncate">{range.text}</span>
                <button
                  type="button"
                  className="shrink-0 rounded p-0.5 text-content-faint hover:bg-bg-hover hover:text-content"
                  aria-label={t("common.close", { defaultValue: "Remove" })}
                  onClick={() =>
                    setSpoilerRanges((prev) => prev.filter((item) => item.id !== range.id))
                  }
                >
                  <Icon name="close" size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="relative flex min-w-0 flex-1 items-center">
          <textarea
            ref={textareaRef}
            value={value}
            rows={rows}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={t("composer.messageInput", { defaultValue: "Message" })}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? listId : undefined}
            aria-activedescendant={
              menuOpen && suggestions[activeIndex] ? `${listId}-${activeIndex}` : undefined
            }
            onChange={(event) => {
              const next = event.target.value;
              setSpoilerRanges((prev) => remapSpoilerRanges(prev, next));
              onChange(next);
              setCursor(event.target.selectionStart ?? next.length);
              onKeyActivity?.();
            }}
            onSelect={(event) => {
              const el = event.target as HTMLTextAreaElement;
              cachedSelection.current = {
                start: el.selectionStart ?? 0,
                end: el.selectionEnd ?? 0,
              };
              setCursor(el.selectionStart ?? value.length);
            }}
            onClick={(event) => {
              const el = event.target as HTMLTextAreaElement;
              cachedSelection.current = {
                start: el.selectionStart ?? 0,
                end: el.selectionEnd ?? 0,
              };
              setCursor(el.selectionStart ?? value.length);
            }}
            onKeyUp={(event) => {
              const el = event.target as HTMLTextAreaElement;
              cachedSelection.current = {
                start: el.selectionStart ?? 0,
                end: el.selectionEnd ?? 0,
              };
              setCursor(el.selectionStart ?? value.length);
            }}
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
            <div className="absolute bottom-full -left-2 z-20 mb-4 w-80 origin-bottom-left animate-pop-in overflow-hidden rounded-xl border border-border bg-bg-panel p-1 shadow-theme">
              <div className="px-2.5 pb-1.5 pt-1.5 text-[11px] font-semibold text-content-faint">
                {trigger?.type === "user"
                  ? t("composer.mentionUser")
                  : t("composer.channelReference")}
              </div>
              {suggestions.length > 0 ? (
                <ul id={listId} role="listbox" className="max-h-60 space-y-px overflow-y-auto">
                  {suggestions.map((suggestion, index) => (
                    <li key={`${suggestion.kind}-${suggestion.id}`}>
                      <button
                        id={`${listId}-${index}`}
                        type="button"
                        role="option"
                        aria-selected={index === activeIndex}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          applySuggestion(suggestion);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                          index === activeIndex
                            ? "bg-bg-hover text-content"
                            : "text-content-muted hover:bg-bg-hover hover:text-content",
                        )}
                      >
                        {suggestion.kind === "user" ? (
                          <>
                            <Avatar
                              name={suggestion.label}
                              avatarUrl={suggestion.avatarUrl}
                              size={24}
                            />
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
                <div className="px-2.5 pb-2.5 pt-1 text-sm text-content-faint">
                  {trigger?.query ? t("composer.noResults") : t("composer.typeToSearch")}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);
