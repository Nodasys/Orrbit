import { cn } from "../../lib/cn.js";

export type StatusHistoryDay = {
  date: string;
  overall: string;
  incidentCount: number;
  title: string | null;
  hasMonitoringCoverage: boolean;
};

const DAY_BG: Record<string, string> = {
  operational: "bg-success",
  minor: "bg-amber-500",
  partial: "bg-danger/50",
  major: "bg-danger",
  maintenance: "bg-brand",
  no_data: "bg-bg-raised border border-border",
};

function dayLabel(day: StatusHistoryDay): string {
  const parts = [day.date, day.overall.replace(/_/g, " ")];
  if (day.incidentCount > 0) parts.push(`${day.incidentCount} incident(s)`);
  if (day.title) parts.push(day.title);
  if (!day.hasMonitoringCoverage && day.overall === "no_data") parts.push("no data");
  return parts.join(" · ");
}

export function StatusHistoryStrip({
  days,
  ariaLabel = "Status history",
}: {
  days: StatusHistoryDay[];
  ariaLabel?: string;
}) {
  return (
    <div
      role="list"
      aria-label={ariaLabel}
      className="flex max-w-full gap-0.5 overflow-x-auto pb-1 motion-reduce:scroll-auto"
    >
      {days.map((day) => (
        <button
          key={day.date}
          type="button"
          role="listitem"
          title={dayLabel(day)}
          aria-label={dayLabel(day)}
          className={cn(
            "h-7 min-w-[0.625rem] flex-1 basis-0 rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 sm:max-w-[0.75rem] sm:flex-none sm:basis-auto",
            DAY_BG[day.overall] ?? DAY_BG.no_data,
          )}
        />
      ))}
    </div>
  );
}
