import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  DISPLAY_PRESENCE_SORT_ORDER,
  normalizeDisplayPresence,
  resolveWorkspaceMemberName,
  type DisplayPresenceStatus,
  type WorkspaceMemberDTO,
} from "@orrbit/shared";
import { useChatStore } from "../../store/chat.js";
import { useSettingsStore } from "../../store/settings.js";
import { Spinner } from "../ui/Spinner.js";
import { Icon } from "../ui/Icons.js";
import { WorkspaceMemberItem } from "./WorkspaceMemberItem.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { buildMemberContextMenu } from "../../lib/contextMenus.js";

const groupOrder: DisplayPresenceStatus[] = [
  "online",
  "away",
  "do_not_disturb",
  "offline",
];

function normalizeMember(member: WorkspaceMemberDTO): WorkspaceMemberDTO {
  return {
    ...member,
    workspaceDisplayName: member.workspaceDisplayName ?? null,
    presenceStatus: normalizeDisplayPresence(member.presenceStatus),
  };
}

export function WorkspaceMembersPanel() {
  const { t } = useTranslation();
  const members = useChatStore((state) => state.workspaceMembers);
  const loadingMembers = useChatStore((state) => state.loadingMembers);
  const membersError = useChatStore((state) => state.membersError);
  const showMemberList = useSettingsStore((state) => state.machine?.showMemberList ?? true);
  const updateMachine = useSettingsStore((state) => state.updateMachine);

  const normalizedMembers = useMemo(
    () => members.map(normalizeMember),
    [members],
  );

  const grouped = useMemo(() => {
    const sorted = [...normalizedMembers].sort((a, b) => {
      const order =
        DISPLAY_PRESENCE_SORT_ORDER[a.presenceStatus] -
        DISPLAY_PRESENCE_SORT_ORDER[b.presenceStatus];
      if (order !== 0) return order;
      return resolveWorkspaceMemberName(a).localeCompare(resolveWorkspaceMemberName(b));
    });
    const groups = groupOrder
      .map((status) => ({
        status,
        members: sorted.filter((member) => member.presenceStatus === status),
      }))
      .filter((group) => group.members.length > 0);
    return groups.length > 0 ? groups : [{ status: "offline" as const, members: sorted }];
  }, [normalizedMembers]);

  if (!showMemberList) return null;

  return (
    <aside className="flex h-full min-h-0 w-[272px] shrink-0 flex-col border-l border-border bg-bg-raised">
      <header className="app-drag flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
        <div>
          <h2 className="text-xs font-semibold text-content">{t("members.title")}</h2>
          <p className="text-[10px] text-content-faint">
            {t("members.count", { count: normalizedMembers.length })}
          </p>
        </div>
        <button
          type="button"
          title={t("layout.hideMembers")}
          aria-label={t("layout.hideMembers")}
          onClick={() => void updateMachine({ showMemberList: false })}
          className="app-no-drag rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
        >
          <Icon name="chevron" size={13} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loadingMembers && normalizedMembers.length === 0 ? (
          <div className="flex h-24 items-center justify-center">
            <Spinner />
          </div>
        ) : membersError ? (
          <p className="px-2 py-6 text-center text-[11px] text-danger">{membersError}</p>
        ) : normalizedMembers.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] text-content-faint">
            {t("members.empty")}
          </p>
        ) : (
          <div className="space-y-3">
            {grouped.map((group) => (
              <section key={group.status}>
                <h3 className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-content-faint">
                  {t(`presence.${group.status}`)} — {group.members.length}
                </h3>
                <div className="space-y-0.5">
                  {group.members.map((member) => (
                    <WorkspaceMemberItem
                      key={member.id}
                      member={member}
                      onContextMenu={(event) =>
                        openContextMenu(event, buildMemberContextMenu(member))
                      }
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
