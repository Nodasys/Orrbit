import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { bindingsForPlatform, effectiveChord, findConflicts } from "../../../commands/bindings.js";
import { useCommandBindingsStore } from "../../../commands/bindings-store.js";
import { fuzzyScore } from "../../../commands/fuzzy.js";
import {
  chordFromEvent,
  detectPlatform,
  formatChord,
  isDangerousOsChord,
  isModifierOnlyEvent,
} from "../../../commands/keys.js";
import { listCommands } from "../../../commands/registry.js";
import type { CommandCategory, CommandDefinition, KeyChord } from "../../../commands/types.js";
import { cn } from "../../../lib/cn.js";
import { fieldClass } from "../../../lib/fieldStyles.js";
import { useSettingsStore } from "../../../store/settings.js";
import { Button } from "../../ui/Button.js";
import { SettingsRow, SettingsSection } from "../SettingsControls.js";

const CATEGORIES: CommandCategory[] = [
  "application",
  "navigation",
  "search",
  "conversation",
  "composer",
  "message",
  "view",
  "status",
  "call",
  "developer",
  "settings",
];

function ShortcutRecorder({
  onConfirm,
  onCancel,
}: {
  onConfirm: (chord: KeyChord | null) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [live, setLive] = useState<KeyChord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const platform = detectPlatform();

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="group"
      aria-label={t("commands.recorder.label", { defaultValue: "Shortcut recorder" })}
      aria-live="polite"
      className="rounded-md border border-brand bg-bg-raised px-3 py-3 outline-none focus-visible:ring-2 focus-visible:ring-brand"
      onKeyDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") {
          onCancel();
          return;
        }
        if (event.key === "Backspace" || event.key === "Delete") {
          onConfirm(null);
          return;
        }
        if (isModifierOnlyEvent(event.nativeEvent)) return;
        const next = chordFromEvent(event.nativeEvent);
        if (!next) return;
        setLive(next);
        if (isDangerousOsChord(next, platform)) {
          setError(
            t("commands.recorder.dangerous", {
              defaultValue: "This combination is reserved by the operating system.",
            }),
          );
          return;
        }
        setError(null);
      }}
    >
      <p className="text-sm text-content">
        {live
          ? formatChord(live, platform)
          : t("commands.recorder.prompt", {
              defaultValue: "Press a key combination… (Esc cancel, Backspace clear)",
            })}
      </p>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          disabled={!live || Boolean(error)}
          onClick={() => live && onConfirm(live)}
        >
          {t("common.save", { defaultValue: "Save" })}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("common.cancel", { defaultValue: "Cancel" })}
        </Button>
      </div>
    </div>
  );
}

export function KeyboardShortcutsSection() {
  const { t } = useTranslation();
  const overrides = useCommandBindingsStore((s) => s.overrides);
  const setOverride = useCommandBindingsStore((s) => s.setOverride);
  const resetCommand = useCommandBindingsStore((s) => s.resetCommand);
  const resetCategory = useCommandBindingsStore((s) => s.resetCategory);
  const resetAll = useCommandBindingsStore((s) => s.resetAll);
  const exportDocument = useCommandBindingsStore((s) => s.exportDocument);
  const importDocument = useCommandBindingsStore((s) => s.importDocument);
  const developerMode = useSettingsStore((s) => s.machine?.developerMode);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CommandCategory | "all">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{
    commandId: string;
    chord: KeyChord;
    others: Array<{ commandId: string }>;
  } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const platform = detectPlatform();
  const fileRef = useRef<HTMLInputElement>(null);

  const commands = useMemo(() => {
    return listCommands()
      .filter((command) => {
        if (category !== "all" && command.category !== category) return false;
        if (command.requiresDeveloperMode && !developerMode && category !== "developer") {
          // still list under developer filter
        }
        const label = t(command.labelKey, { defaultValue: command.id });
        const description = command.descriptionKey
          ? t(command.descriptionKey, { defaultValue: "" })
          : "";
        const chord = formatChord(effectiveChord(command, overrides, platform), platform);
        return (
          !query.trim() ||
          fuzzyScore(
            query,
            label,
            description,
            command.id,
            chord,
            command.category,
            ...(command.keywords ?? []),
          ) > 0
        );
      })
      .sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));
  }, [category, query, overrides, developerMode, platform, t]);

  const applyChord = (commandId: string, chord: KeyChord | null, replace = false) => {
    if (chord) {
      const others = findConflicts(commandId, chord, overrides, platform);
      if (others.length > 0 && !replace) {
        setConflict({ commandId, chord, others });
        return;
      }
      if (replace) {
        for (const other of others) {
          setOverride(other.commandId, null);
        }
      }
    }
    setOverride(commandId, chord);
    setEditingId(null);
    setConflict(null);
    setStatus(t("commands.settings.saved", { defaultValue: "Shortcut updated." }));
  };

  return (
    <SettingsSection
      title={t("settings.nav.keyboardShortcuts", { defaultValue: "Keyboard shortcuts" })}
      description={t("commands.settings.description", {
        defaultValue: "Customize shortcuts for Orrbit. Changes apply immediately.",
      })}
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("commands.settings.search", { defaultValue: "Search shortcuts…" })}
          className={cn(fieldClass, "min-w-[12rem] flex-1")}
          aria-label={t("commands.settings.search", { defaultValue: "Search shortcuts…" })}
        />
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value as CommandCategory | "all")}
          className={fieldClass}
          aria-label={t("commands.settings.category", { defaultValue: "Category" })}
        >
          <option value="all">
            {t("commands.settings.allCategories", { defaultValue: "All" })}
          </option>
          {CATEGORIES.map((id) => (
            <option key={id} value={id}>
              {t(`commands.categories.${id}`, { defaultValue: id })}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" onClick={() => resetAll()}>
          {t("commands.settings.resetAll", { defaultValue: "Reset all" })}
        </Button>
        {category !== "all" && (
          <Button size="sm" variant="ghost" onClick={() => resetCategory(category)}>
            {t("commands.settings.resetCategory", { defaultValue: "Reset category" })}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const blob = new Blob([exportDocument()], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "orrbit-shortcuts.json";
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          {t("commands.settings.export", { defaultValue: "Export" })}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
          {t("commands.settings.import", { defaultValue: "Import" })}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            try {
              const raw = JSON.parse(await file.text());
              const result = importDocument(raw);
              setStatus(
                result.ok
                  ? t("commands.settings.imported", { defaultValue: "Shortcuts imported." })
                  : result.error,
              );
            } catch {
              setStatus(t("commands.settings.importFailed", { defaultValue: "Import failed." }));
            }
          }}
        />
      </div>

      {status && (
        <p className="mb-3 text-xs text-content-muted" role="status" aria-live="polite">
          {status}
        </p>
      )}

      {conflict && (
        <div
          className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-sm"
          role="alertdialog"
          aria-live="assertive"
        >
          <p>
            {t("commands.settings.conflict", {
              defaultValue: "This shortcut is already used by “{{label}}”.",
              label: t(
                listCommands().find((c) => c.id === conflict.others[0]?.commandId)?.labelKey ?? "",
                {
                  defaultValue: conflict.others[0]?.commandId,
                },
              ),
            })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => applyChord(conflict.commandId, conflict.chord, true)}>
              {t("commands.settings.replace", { defaultValue: "Replace" })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                // Keep both only when contexts are exclusive — still warn; user opts in explicitly.
                const target = listCommands().find((c) => c.id === conflict.commandId);
                const other = listCommands().find((c) => c.id === conflict.others[0]?.commandId);
                const exclusive =
                  target && other && !target.contexts.some((ctx) => other.contexts.includes(ctx));
                if (exclusive) {
                  setOverride(conflict.commandId, conflict.chord);
                  setConflict(null);
                  setEditingId(null);
                  setStatus(
                    t("commands.settings.keptBoth", {
                      defaultValue: "Kept both — contexts do not overlap.",
                    }),
                  );
                } else {
                  setStatus(
                    t("commands.settings.cannotKeepBoth", {
                      defaultValue: "Contexts overlap; choose Replace or Cancel.",
                    }),
                  );
                }
              }}
            >
              {t("commands.settings.keepBoth", { defaultValue: "Keep both" })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setConflict(null);
                setEditingId(null);
              }}
            >
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
          </div>
        </div>
      )}

      <div className="divide-y divide-border-subtle rounded-md border border-border">
        {commands.map((command) => (
          <CommandShortcutRow
            key={command.id}
            command={command}
            editing={editingId === command.id}
            onEdit={() => setEditingId(command.id)}
            onCancelEdit={() => setEditingId(null)}
            onConfirm={(chord) => applyChord(command.id, chord)}
            onReset={() => {
              resetCommand(command.id);
              setStatus(t("commands.settings.resetOne", { defaultValue: "Shortcut reset." }));
            }}
            developerMode={Boolean(developerMode)}
          />
        ))}
      </div>
    </SettingsSection>
  );
}

function CommandShortcutRow({
  command,
  editing,
  onEdit,
  onCancelEdit,
  onConfirm,
  onReset,
  developerMode,
}: {
  command: CommandDefinition;
  editing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onConfirm: (chord: KeyChord | null) => void;
  onReset: () => void;
  developerMode: boolean;
}) {
  const { t } = useTranslation();
  const overrides = useCommandBindingsStore((s) => s.overrides);
  const platform = detectPlatform();
  const current = effectiveChord(command, overrides, platform);
  const defaults = bindingsForPlatform(command.defaultBindings, platform);
  const unavailable =
    (command.requiresDeveloperMode && !developerMode) ||
    (command.isAvailable &&
      !command.isAvailable({
        platform,
        developerMode,
        activeContexts: new Set(["global"]),
      }));

  return (
    <div className={cn("px-3 py-3", unavailable && "opacity-60")}>
      <SettingsRow
        label={t(command.labelKey, { defaultValue: command.id })}
        description={
          command.descriptionKey
            ? t(command.descriptionKey, { defaultValue: "" })
            : t(`commands.categories.${command.category}`, { defaultValue: command.category })
        }
      >
        <div className="flex flex-col items-end gap-2">
          {editing && command.customizable ? (
            <ShortcutRecorder onConfirm={onConfirm} onCancel={onCancelEdit} />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <kbd className="rounded border border-border bg-bg-raised px-2 py-1 text-[11px] text-content">
                  {formatChord(current, platform) ||
                    t("commands.settings.unassigned", { defaultValue: "Unassigned" })}
                </kbd>
                {command.customizable && !unavailable && (
                  <Button size="sm" variant="ghost" onClick={onEdit}>
                    {t("common.edit", { defaultValue: "Edit" })}
                  </Button>
                )}
                {command.customizable && (
                  <Button size="sm" variant="ghost" onClick={onReset}>
                    {t("commands.settings.reset", { defaultValue: "Reset" })}
                  </Button>
                )}
              </div>
              <p className="text-[10px] text-content-faint">
                {t("commands.settings.default", { defaultValue: "Default" })}:{" "}
                {formatChord(defaults[0] ?? null, platform) || "—"} · {command.contexts.join(", ")}
                {command.handledByElectron
                  ? ` · ${t("commands.settings.electronManaged", { defaultValue: "Built-in shortcut" })}`
                  : ""}
                {unavailable && command.unavailableReasonKey
                  ? ` · ${t(command.unavailableReasonKey, { defaultValue: "Unavailable" })}`
                  : ""}
              </p>
            </>
          )}
        </div>
      </SettingsRow>
    </div>
  );
}
