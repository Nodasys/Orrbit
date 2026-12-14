import {
  DISPLAY_PRESENCE_SORT_ORDER,
  type DisplayPresenceStatus,
  normalizeDisplayPresence,
  resolveWorkspaceMemberName,
  type WorkspaceMemberDTO,
} from "@orrbit/shared";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildMemberContextMenu } from "../../lib/contextMenus.js";
import { useChatStore } from "../../store/chat.js";
import { useSettingsStore } from "../../store/settings.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { Spinner } from "../ui/Spinner.js";
import { WorkspaceMemberItem } from "./WorkspaceMemberItem.js";

const groupOrder: DisplayPresenceStatus[] = ["online", "away", "do_not_disturb", "offline"];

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

  const normalizedMembers = useMemo(() => members.map(normalizeMember), [members]);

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
    <aside className="flex h-full min-h-0 w-[248px] shrink-0 flex-col border-l border-border-subtle bg-bg-raised">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border-subtle px-4">
        <h2 className="text-[13px] font-semibold text-content">{t("members.title")}</h2>
        <span className="rounded-full bg-bg-hover px-1.5 text-[11px] font-medium tabular-nums text-content-faint">
          {normalizedMembers.length}
        </span>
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
                <h3 className="mb-1 flex items-center gap-1.5 px-2 text-[12px] font-semibold text-content-faint">
                  {t(`presence.${group.status}`)}
                  <span className="rounded-md bg-bg-hover px-1.5 text-[10.5px] font-medium leading-[17px] tabular-nums">
                    {group.members.length}
                  </span>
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
