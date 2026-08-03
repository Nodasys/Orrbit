import { chordsEqual, detectPlatform, type HostPlatform, normalizeChord } from "./keys.js";
import { listCommands } from "./registry.js";
import type {
  CommandBindingOverride,
  CommandBindingsDocument,
  CommandDefinition,
  KeyChord,
  PlatformBindings,
} from "./types.js";
import { COMMAND_BINDINGS_SCHEMA_VERSION } from "./types.js";

export function bindingsForPlatform(
  platformBindings: PlatformBindings,
  platform: HostPlatform = detectPlatform(),
): KeyChord[] {
  const raw =
    (platform === "mac"
      ? platformBindings.mac
      : platform === "linux"
        ? platformBindings.linux
        : platformBindings.win) ?? platformBindings.default;
  if (!raw) return [];
  return (Array.isArray(raw) ? raw : [raw]).map(normalizeChord);
}

export function effectiveChord(
  command: CommandDefinition,
  overrides: CommandBindingOverride[],
  platform: HostPlatform = detectPlatform(),
): KeyChord | null {
  const override = overrides.find((item) => item.commandId === command.id);
  if (override) return override.chord ? normalizeChord(override.chord) : null;
  const defaults = bindingsForPlatform(command.defaultBindings, platform);
  return defaults[0] ?? null;
}

export function buildChordIndex(
  overrides: CommandBindingOverride[],
  platform: HostPlatform = detectPlatform(),
  options: { forExecution?: boolean } = {},
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const command of listCommands()) {
    if (options.forExecution && (command.deferToTarget || command.handledByElectron)) continue;
    const chord = effectiveChord(command, overrides, platform);
    if (!chord) continue;
    const key = chordKey(chord);
    const list = index.get(key) ?? [];
    list.push(command.id);
    index.set(key, list);
  }
  return index;
}

export function chordKey(chord: KeyChord): string {
  return [
    chord.ctrlOrMeta ? "1" : "0",
    chord.alt ? "1" : "0",
    chord.shift ? "1" : "0",
    chord.code,
  ].join("|");
}

export function findConflicts(
  commandId: string,
  chord: KeyChord,
  overrides: CommandBindingOverride[],
  platform: HostPlatform = detectPlatform(),
): Array<{ commandId: string; contexts: string[] }> {
  const conflicts: Array<{ commandId: string; contexts: string[] }> = [];
  const target = listCommands().find((c) => c.id === commandId);
  if (!target) return conflicts;
  for (const command of listCommands()) {
    if (command.id === commandId) continue;
    const other = effectiveChord(command, overrides, platform);
    if (!other || !chordsEqual(other, chord)) continue;
    const overlap = target.contexts.some((ctx) => command.contexts.includes(ctx));
    if (overlap) {
      conflicts.push({ commandId: command.id, contexts: command.contexts });
    }
  }
  return conflicts;
}

export function parseBindingsDocument(value: unknown): CommandBindingsDocument {
  if (!value || typeof value !== "object") {
    return { version: COMMAND_BINDINGS_SCHEMA_VERSION, overrides: [] };
  }
  const candidate = value as Partial<CommandBindingsDocument>;
  const overrides: CommandBindingOverride[] = [];
  if (Array.isArray(candidate.overrides)) {
    for (const item of candidate.overrides) {
      if (!item || typeof item.commandId !== "string") continue;
      if (item.chord === null) {
        overrides.push({ commandId: item.commandId, chord: null });
        continue;
      }
      if (
        item.chord &&
        typeof item.chord.code === "string" &&
        typeof item.chord.ctrlOrMeta === "boolean"
      ) {
        overrides.push({
          commandId: item.commandId,
          chord: normalizeChord(item.chord as KeyChord),
        });
      }
    }
  }
  return {
    version: Number(candidate.version) || COMMAND_BINDINGS_SCHEMA_VERSION,
    overrides,
  };
}

export function exportBindingsDocument(
  overrides: CommandBindingOverride[],
): CommandBindingsDocument {
  return {
    version: COMMAND_BINDINGS_SCHEMA_VERSION,
    overrides: overrides.map((item) => ({
      commandId: item.commandId,
      chord: item.chord ? normalizeChord(item.chord) : null,
    })),
  };
}

/** Migrate renamed command IDs. */
const ID_MIGRATIONS: Record<string, string> = {
  "app.search": "app.openCommandPalette",
};

export function migrateOverrides(overrides: CommandBindingOverride[]): CommandBindingOverride[] {
  const known = new Set(listCommands().map((c) => c.id));
  const next: CommandBindingOverride[] = [];
  for (const item of overrides) {
    const id = ID_MIGRATIONS[item.commandId] ?? item.commandId;
    if (!known.has(id)) continue; // drop removed commands
    next.push({ ...item, commandId: id });
  }
  return next;
}
