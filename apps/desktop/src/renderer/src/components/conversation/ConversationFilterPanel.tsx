import type { ConversationPriority, ConversationStatus } from "@orrbit/shared";
import { CONVERSATION_PRIORITIES, CONVERSATION_STATUSES } from "@orrbit/shared";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useConversationStore } from "../../store/conversations.js";

interface ConversationFilterPanelProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
}

export function ConversationFilterPanel({
  open,
  onClose,
  anchorRef,
}: ConversationFilterPanelProps) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  const filters = useConversationStore((s) => s.filters);
  const setFilters = useConversationStore((s) => s.setFilters);
  const labels = useConversationStore((s) => s.workspaceLabels);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onMouseDown = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      if (anchorRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  const clearFilters = () => {
    void setFilters({
      status: undefined,
      priority: undefined,
      labelId: undefined,
      assignedUserId: undefined,
    });
    onClose();
  };

  return (
    <div
      ref={panelRef}
      className="absolute right-0 top-full z-30 mt-1 w-64 rounded-md border border-border bg-bg-panel p-3 shadow-xl"
    >
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-content">{t("conversations.filterTitle")}</p>
        <button
          type="button"
          onClick={clearFilters}
          className="text-[10px] text-brand hover:underline"
        >
          {t("conversations.clearFilters")}
        </button>
      </div>

      <FilterGroup label={t("conversations.filterAssignment")}>
        <FilterOption
          active={filters.filter === "all" && !filters.folderId}
          label={t("conversations.filterAny")}
          onClick={() => void setFilters({ filter: "all", folderId: undefined })}
        />
        <FilterOption
          active={filters.filter === "mine"}
          label={t("conversations.tabMine")}
          onClick={() => void setFilters({ filter: "mine", folderId: undefined })}
        />
        <FilterOption
          active={filters.filter === "unassigned"}
          label={t("conversations.tabUnassigned")}
          onClick={() => void setFilters({ filter: "unassigned", folderId: undefined })}
        />
      </FilterGroup>

      <FilterGroup label={t("conversations.filterStatus")}>
        <FilterOption
          active={!filters.status}
          label={t("conversations.filterAny")}
          onClick={() => void setFilters({ status: undefined })}
        />
        {CONVERSATION_STATUSES.map((status) => (
          <FilterOption
            key={status}
            active={filters.status === status}
            label={t(`status.${status}`)}
            onClick={() => void setFilters({ status })}
          />
        ))}
      </FilterGroup>

      <FilterGroup label={t("conversations.filterPriority")}>
        <FilterOption
          active={!filters.priority}
          label={t("conversations.filterAny")}
          onClick={() => void setFilters({ priority: undefined })}
        />
        {CONVERSATION_PRIORITIES.map((priority) => (
          <FilterOption
            key={priority}
            active={filters.priority === priority}
            label={t(`priority.${priority}`)}
            onClick={() => void setFilters({ priority })}
          />
        ))}
      </FilterGroup>

      {labels.length > 0 && (
        <FilterGroup label={t("conversations.filterLabels")}>
          <FilterOption
            active={!filters.labelId}
            label={t("conversations.filterAny")}
            onClick={() => void setFilters({ labelId: undefined })}
          />
          {labels.map((label) => (
            <FilterOption
              key={label.id}
              active={filters.labelId === label.id}
              label={label.name}
              onClick={() => void setFilters({ labelId: label.id })}
            />
          ))}
        </FilterGroup>
      )}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-2 border-t border-border pt-2 first:mt-0 first:border-t-0 first:pt-0">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
        {label}
      </p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function FilterOption({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center rounded px-2 py-1 text-left text-[11px]",
        active
          ? "bg-selected font-medium text-selected-fg"
          : "text-content-muted hover:bg-bg-hover",
      )}
    >
      {label}
    </button>
  );
}

export function countActiveConversationFilters(filters: {
  status?: ConversationStatus;
  priority?: ConversationPriority;
  labelId?: string;
  filter?: string;
  folderId?: string;
}): number {
  let count = 0;
  if (filters.status) count += 1;
  if (filters.priority) count += 1;
  if (filters.labelId) count += 1;
  return count;
}
