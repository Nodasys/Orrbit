import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { formatChord, detectPlatform } from "./keys.js";
import { effectiveChord } from "./bindings.js";
import { useCommandBindingsStore } from "./bindings-store.js";
import { listCommands, getCommand } from "./registry.js";
import { runCommand, isCommandRunnable } from "./listener.js";
import type { CommandDefinition } from "./types.js";
import { useChatStore } from "../store/chat.js";
import { isFeatureEnabled, type FeatureFlagId } from "../lib/feature-flags.js";
import { useSettingsStore } from "../store/settings.js";
import { fuzzyScore } from "./fuzzy.js";

export { fuzzyScore } from "./fuzzy.js";

export type PaletteItemKind = "command" | "channel" | "workspace" | "settings";

export interface PaletteItem {
  id: string;
  kind: PaletteItemKind;
  label: string;
  description?: string;
  group: string;
  shortcut?: string;
  disabled?: boolean;
  disabledReason?: string;
  score: number;
  run: () => void | Promise<void>;
}

function commandLabel(
  command: CommandDefinition,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  return t(command.labelKey, { defaultValue: command.id, n: command.id.split(".").pop() });
}

export function usePaletteItems(query: string): PaletteItem[] {
  const { t } = useTranslation();
  const overrides = useCommandBindingsStore((s) => s.overrides);
  const recent = useCommandBindingsStore((s) => s.recentCommandIds);
  const channels = useChatStore((s) => s.channels);
  const workspaces = useChatStore((s) => s.workspaces);
  const selectChannel = useChatStore((s) => s.selectChannel);
  const selectWorkspace = useChatStore((s) => s.selectWorkspace);
  const developerMode = useSettingsStore((s) => s.machine?.developerMode);
  const platform = detectPlatform();

  return useMemo(() => {
    const items: PaletteItem[] = [];
    const q = query.trim();

    for (const command of listCommands()) {
      if (!command.paletteVisible) continue;
      if (command.requiresDeveloperMode && !developerMode) continue;
      if (command.featureFlag && !isFeatureEnabled(command.featureFlag as FeatureFlagId)) {
        if (!command.id.startsWith("settings.open.")) continue;
      }
      const label = commandLabel(command, t);
      const description = command.descriptionKey
        ? t(command.descriptionKey, { defaultValue: "" })
        : "";
      const score = fuzzyScore(q, label, description, command.id, ...(command.keywords ?? []));
      if (q && score <= 0) continue;
      const binding = effectiveChord(command, overrides, platform);
      const available =
        isCommandRunnable(command.id) &&
        (!command.isAvailable ||
          command.isAvailable({
            platform,
            developerMode: Boolean(developerMode),
            activeContexts: new Set(["global"]),
          }));
      const recentBoost = recent.includes(command.id) ? 15 - recent.indexOf(command.id) : 0;
      items.push({
        id: command.id,
        kind: "command",
        label,
        description: description || undefined,
        group: t(`commands.categories.${command.category}`, { defaultValue: command.category }),
        shortcut: formatChord(binding, platform) || undefined,
        disabled: !available,
        disabledReason: command.unavailableReasonKey
          ? t(command.unavailableReasonKey, { defaultValue: "Unavailable" })
          : undefined,
        score: score + recentBoost,
        run: () => void runCommand(command.id),
      });
    }

    for (const channel of channels) {
      const label = `#${channel.name}`;
      const score = fuzzyScore(q, label, channel.name, "channel");
      if (q && score <= 0) continue;
      items.push({
        id: `channel:${channel.id}`,
        kind: "channel",
        label,
        group: t("commands.palette.channels", { defaultValue: "Channels" }),
        score: score + (q ? 5 : 0),
        run: async () => {
          await selectChannel(channel.id);
        },
      });
    }

    for (const workspace of workspaces) {
      const score = fuzzyScore(q, workspace.name, "workspace");
      if (q && score <= 0) continue;
      items.push({
        id: `workspace:${workspace.id}`,
        kind: "workspace",
        label: workspace.name,
        group: t("commands.palette.workspaces", { defaultValue: "Workspaces" }),
        score,
        run: async () => {
          await selectWorkspace(workspace.id);
        },
      });
    }

    items.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    return items.slice(0, 40);
  }, [
    query,
    overrides,
    recent,
    channels,
    workspaces,
    selectChannel,
    selectWorkspace,
    developerMode,
    platform,
    t,
  ]);
}

export function useShortcutLabel(commandId: string): string {
  const overrides = useCommandBindingsStore((s) => s.overrides);
  const command = getCommand(commandId);
  if (!command) return "";
  return formatChord(effectiveChord(command, overrides)) || "";
}
