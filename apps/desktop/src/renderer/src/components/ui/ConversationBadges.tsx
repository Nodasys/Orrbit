import type {
  ConversationPriority,
  ConversationStatus,
  LabelDTO,
  WorkflowColorKey,
} from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

const colorClasses: Record<WorkflowColorKey, string> = {
  slate: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  blue: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  cyan: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  green: "bg-green-500/15 text-green-700 dark:text-green-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  red: "bg-red-500/15 text-red-700 dark:text-red-300",
  purple: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  pink: "bg-pink-500/15 text-pink-700 dark:text-pink-300",
};

const priorityClasses: Record<ConversationPriority, string> = {
  low: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  normal: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  high: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  urgent: "bg-red-500/15 text-red-700 dark:text-red-300",
};

const statusClasses: Record<ConversationStatus, string> = {
  open: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  resolved: "bg-green-500/15 text-green-700 dark:text-green-300",
  archived: "bg-slate-500/15 text-slate-700 dark:text-slate-400",
};

const badgeBase =
  "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[10.5px] font-medium capitalize leading-none";

export function LabelBadge({ label, className }: { label: LabelDTO; className?: string }) {
  return (
    <span className={cn(badgeBase, colorClasses[label.colorKey], className)}>{label.name}</span>
  );
}

export function PriorityBadge({
  priority,
  className,
}: {
  priority: ConversationPriority;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <span className={cn(badgeBase, priorityClasses[priority], className)}>
      {t(`priority.${priority}`)}
    </span>
  );
}

export function StatusBadge({
  status,
  className,
}: {
  status: ConversationStatus;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <span className={cn(badgeBase, statusClasses[status], className)}>{t(`status.${status}`)}</span>
  );
}
