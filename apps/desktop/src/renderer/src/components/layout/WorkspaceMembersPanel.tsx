import {
  DISPLAY_PRESENCE_SORT_ORDER,
  type DisplayPresenceStatus,
  normalizeDisplayPresence,
  resolveWorkspaceMemberName,
  type WorkspaceMemberDTO,
} from "@orrbit/shared";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { buildMemberContextMenu } from "../../lib/contextMenus.js";
import { useChatStore } from "../../store/chat.js";
import { usePanelWidth } from "../../store/panelWidths.js";
import { usePresenceStore } from "../../store/presence.js";
import { useSettingsStore } from "../../store/settings.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { PanelResizeHandle } from "./PanelResizeHandle.js";
import { WorkspaceMemberItem } from "./WorkspaceMemberItem.js";

const groupOrder: DisplayPresenceStatus[] = ["online", "away", "do_not_disturb", "offline"];

const groupDot: Record<DisplayPresenceStatus, string> = {
  online: "bg-success",
  away: "bg-warning",
  do_not_disturb: "bg-danger",
  offline: "bg-content-faint/60",
};

function normalizeMember(member: WorkspaceMemberDTO): WorkspaceMemberDTO {
  return {
    ...member,
    workspaceDisplayName: member.workspaceDisplayName ?? null,
    presenceStatus: normalizeDisplayPresence(member.presenceStatus),
  };
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function WorkspaceMembersPanel() {
  const { t } = useTranslation();
  const members = useChatStore((state) => state.workspaceMembers);
  const loadingMembers = useChatStore((state) => state.loadingMembers);
  const membersError = useChatStore((state) => state.membersError);
  const showMemberList = useSettingsStore((state) => state.machine?.showMemberList ?? true);
  const presenceMap = usePresenceStore((state) => state.presenceMap);
  const width = usePanelWidth("members");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Partial<Record<DisplayPresenceStatus, boolean>>>({});
  const searchRef = useRef<HTMLInputElement>(null);

  // Group on live presence so a member who just came online moves up immediately.
  const normalizedMembers = useMemo(
    () =>
      members.map((member) => {
        const normalized = normalizeMember(member);
        const live = presenceMap[member.user.id]?.presenceStatus;
        return live
          ? { ...normalized, presenceStatus: normalizeDisplayPresence(live) }
          : normalized;
      }),
    [members, presenceMap],
  );

  const needle = fold(query.trim());
  const visibleMembers = useMemo(() => {
    if (!needle) return normalizedMembers;
    return normalizedMembers.filter((member) =>
      fold(
        `${resolveWorkspaceMemberName(member)} ${member.user.username ?? ""} ${member.user.displayName ?? ""}`,
      ).includes(needle),
    );
  }, [normalizedMembers, needle]);

  const grouped = useMemo(() => {
    const sorted = [...visibleMembers].sort((a, b) => {
      const order =
        DISPLAY_PRESENCE_SORT_ORDER[a.presenceStatus] -
        DISPLAY_PRESENCE_SORT_ORDER[b.presenceStatus];
      if (order !== 0) return order;
      return resolveWorkspaceMemberName(a).localeCompare(resolveWorkspaceMemberName(b));
    });
    return groupOrder
      .map((status) => ({
        status,
        members: sorted.filter((member) => member.presenceStatus === status),
      }))
      .filter((group) => group.members.length > 0);
  }, [visibleMembers]);

  const onlineCount = normalizedMembers.filter(
    (member) => member.presenceStatus !== "offline",
  ).length;

  if (!showMemberList) return null;

  const toggleSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setQuery("");
      return;
    }
    setSearchOpen(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  return (
    <aside
      style={{ width }}
      aria-label={t("members.title")}
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border-subtle bg-bg-raised"
    >
      <PanelResizeHandle panel="members" edge="left" />
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border-subtle pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold leading-4 text-content">{t("members.title")}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-3 text-content-faint">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            {t("members.onlineSummary", { online: onlineCount, count: normalizedMembers.length })}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleSearch}
          aria-label={t("members.search")}
          aria-pressed={searchOpen}
          title={t("members.search")}
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-lg transition-colors",
            searchOpen
              ? "bg-brand/15 text-brand"
              : "text-content-faint hover:bg-bg-hover hover:text-content",
          )}
        >
          <Icon name="search" size={15} />
        </button>
      </header>

      {searchOpen && (
        <div className="shrink-0 animate-slide-down px-3 pt-3">
          <label className="flex h-8 items-center gap-2 rounded-lg border border-border-subtle bg-bg px-2.5 text-content-faint transition-colors focus-within:border-brand/50">
            <Icon name="search" size={13} />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  toggleSearch();
                }
              }}
              placeholder={t("members.searchPlaceholder")}
              aria-label={t("members.search")}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-content outline-none placeholder:text-content-faint"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("common.clear")}
                className="rounded p-0.5 hover:text-content"
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </label>
        </div>
      )}

      <div data-dense-list className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2">
        {loadingMembers && normalizedMembers.length === 0 ? (
          <div className="flex h-24 items-center justify-center">
            <Spinner />
          </div>
        ) : membersError ? (
          <p className="px-2 py-6 text-center text-[12px] text-danger">{membersError}</p>
        ) : grouped.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-bg-hover text-content-faint">
              <Icon name="team" size={18} />
            </span>
            <p className="text-[12px] text-content-faint">
              {needle ? t("members.noMatch") : t("members.empty")}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {grouped.map((group) => {
              const isCollapsed = Boolean(collapsed[group.status]) && !needle;
              return (
                <section key={group.status}>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [group.status]: !prev[group.status] }))
                    }
                    aria-expanded={!isCollapsed}
                    className="group/heading flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] font-semibold text-content-faint transition-colors hover:text-content-muted"
                  >
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", groupDot[group.status])} />
                    <span className="truncate">{t(`presence.${group.status}`)}</span>
                    <span className="tabular-nums font-medium opacity-70">
                      {group.members.length}
                    </span>
                    <Icon
                      name="chevron"
                      size={12}
                      className={cn(
                        "ml-auto opacity-0 transition-[transform,opacity] duration-200 group-hover/heading:opacity-100",
                        isCollapsed ? "rotate-0 opacity-100" : "rotate-90",
                      )}
                    />
                  </button>
                  <div
                    className={cn(
                      "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                      isCollapsed ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
                    )}
                  >
                    <div className="min-h-0 space-y-px overflow-hidden">
                      {group.members.map((member) => (
                        <WorkspaceMemberItem
                          key={member.id}
                          member={member}
                          dimmed={group.status === "offline"}
                          onContextMenu={(event) =>
                            openContextMenu(event, buildMemberContextMenu(member))
                          }
                        />
                      ))}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
