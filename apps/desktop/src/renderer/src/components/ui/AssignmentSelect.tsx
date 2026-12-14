import type { ConversationAssignmentDTO, TeamDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { selectFieldClass } from "../../lib/fieldStyles.js";
import { Icon } from "./Icons.js";

interface AssignmentSelectProps {
  assignment: ConversationAssignmentDTO;
  teams: TeamDTO[];
  disabled?: boolean;
  onChange?: (selection: {
    assignedUserId?: string | null;
    assignedTeamId?: string | null;
  }) => void;
}

export function AssignmentSelect({ assignment, teams, disabled, onChange }: AssignmentSelectProps) {
  const { t } = useTranslation();
  const users = Array.from(
    new Map(teams.flatMap((team) => team.members).map((user) => [user.id, user])).values(),
  );
  const value = assignment.user
    ? `user:${assignment.user.id}`
    : assignment.team
      ? `team:${assignment.team.id}`
      : "unassigned";

  return (
    <div className="relative">
      <Icon
        name={assignment.team ? "team" : "user"}
        size={14}
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
      />
      <select
        aria-label={t("assignment.label")}
        value={value}
        disabled={disabled || !onChange}
        onChange={(event) => {
          const [kind, id] = event.target.value.split(":");
          if (kind === "user") onChange?.({ assignedUserId: id, assignedTeamId: null });
          else if (kind === "team") onChange?.({ assignedTeamId: id, assignedUserId: null });
          else onChange?.({ assignedUserId: null, assignedTeamId: null });
        }}
        className={cn(
          selectFieldClass,
          "h-8 w-full bg-bg-raised py-0 pl-8 pr-7 text-xs transition-colors hover:border-content-faint disabled:cursor-default disabled:opacity-70",
        )}
      >
        <option value="unassigned">{t("assignment.unassigned")}</option>
        {teams.length > 0 && (
          <optgroup label={t("assignment.teams")}>
            {teams.map((team) => (
              <option key={team.id} value={`team:${team.id}`}>
                {team.name}
              </option>
            ))}
          </optgroup>
        )}
        {users.length > 0 && (
          <optgroup label={t("assignment.people")}>
            {users.map((user) => (
              <option key={user.id} value={`user:${user.id}`}>
                {user.displayName}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <Icon
        name="chevron"
        size={13}
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rotate-90 text-content-faint"
      />
    </div>
  );
}
