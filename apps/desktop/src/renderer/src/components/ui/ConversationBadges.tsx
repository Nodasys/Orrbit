import type {
  ConversationPriority,
  ConversationStatus,
  LabelDTO,
  WorkflowColorKey,
} from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

const colorClasses: Record<WorkflowColorKey, string> = {
  slate: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  blue: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  green: "border-green-500/30 bg-green-500/10 text-green-300",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  orange: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  red: "border-red-500/30 bg-red-500/10 text-red-300",
  purple: "border-purple-500/30 bg-purple-500/10 text-purple-300",
  pink: "border-pink-500/30 bg-pink-500/10 text-pink-300",
};

const priorityClasses: Record<ConversationPriority, string> = {
  low: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  normal: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  high: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  urgent: "border-red-500/30 bg-red-500/10 text-red-300",
};

const statusClasses: Record<ConversationStatus, string> = {
  open: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  resolved: "border-green-500/30 bg-green-500/10 text-green-300",
  archived: "border-slate-500/30 bg-slate-500/10 text-slate-400",
};

const badgeBase =
  "inline-flex h-5 items-center rounded border px-1.5 text-[10px] font-semibold capitalize leading-none tracking-wide";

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
