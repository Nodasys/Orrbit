import { type FeatureFlagId, isFeatureEnabled } from "../lib/feature-flags.js";
import { useMessageUiStore } from "../store/messageUi.js";
import { useSettingsStore } from "../store/settings.js";
import { useUiStore } from "../store/ui.js";
import { isInCall } from "../store/voice.js";
import { buildChordIndex, chordKey, effectiveChord } from "./bindings.js";
import { useCommandBindingsStore } from "./bindings-store.js";
import { isEditableTarget, resolveActiveContexts, sortContextsByPriority } from "./context.js";
import { runDismissStack } from "./dismiss.js";
import { chordFromEvent, detectPlatform } from "./keys.js";
import { useCommandPaletteStore } from "./palette-store.js";
import { getCommand, listCommands } from "./registry.js";
import type { CommandContextId, CommandExecutionContext } from "./types.js";
import { CONTEXT_PRIORITY } from "./types.js";

let listening = false;

function buildExecutionContext(event: KeyboardEvent): CommandExecutionContext {
  const machine = useSettingsStore.getState().machine;
  const ui = useUiStore.getState();
  const messageUi = useMessageUiStore.getState();
  const modalOpen = Boolean(document.querySelector("[role='dialog'], [data-orrbit-modal]"));
  const overlayOpen = Boolean(document.querySelector("[data-orrbit-overlay]"));
  return {
    platform: detectPlatform(),
    developerMode: Boolean(machine?.developerMode),
    activeContexts: resolveActiveContexts({
      developerMode: Boolean(machine?.developerMode),
      settingsOpen: ui.activeView === "settings",
      modalOpen,
      overlayOpen,
      dmView: ui.activeView === "dm",
      messageSelected: Boolean(messageUi.selectedMessageId),
      inCall: isInCall(),
      eventTarget: event.target,
    }),
    event,
  };
}

function commandAvailable(commandId: string, ctx: CommandExecutionContext): boolean {
  const command = getCommand(commandId);
  if (!command) return false;
  if (command.requiresDeveloperMode && !ctx.developerMode) return false;
  if (command.featureFlag && !isFeatureEnabled(command.featureFlag as FeatureFlagId)) {
    return false;
  }
  if (command.isAvailable && !command.isAvailable(ctx)) return false;
  return true;
}

function bestContextRank(contexts: CommandContextId[], active: Set<CommandContextId>): number {
  let best = -1;
  for (const ctx of contexts) {
    if (!active.has(ctx)) continue;
    best = Math.max(best, CONTEXT_PRIORITY.indexOf(ctx));
  }
  return best;
}

function pickCandidate(
  candidates: string[],
  ctx: CommandExecutionContext,
  inInput: boolean,
  event: KeyboardEvent,
): string | null {
  const scored: Array<{ id: string; rank: number }> = [];
  for (const commandId of candidates) {
    const command = getCommand(commandId);
    if (!command) continue;
    if (command.deferToTarget) continue;
    if (command.handledByElectron) continue;
    if (event.repeat && !command.allowRepeat) continue;
    if (inInput && !command.allowInInput) continue;
    if (!command.contexts.some((c) => ctx.activeContexts.has(c))) continue;
    if (!commandAvailable(commandId, ctx)) continue;
    scored.push({
      id: commandId,
      rank: bestContextRank(command.contexts, ctx.activeContexts) * 100 - command.contexts.length,
    });
  }
  scored.sort((a, b) => b.rank - a.rank);
  return scored[0]?.id ?? null;
}

export async function runCommand(
  commandId: string,
  ctx?: CommandExecutionContext,
): Promise<boolean> {
  const command = getCommand(commandId);
  if (!command) return false;
  const execution =
    ctx ??
    ({
      platform: detectPlatform(),
      developerMode: Boolean(useSettingsStore.getState().machine?.developerMode),
      activeContexts: new Set(["global"] as const),
    } satisfies CommandExecutionContext);
  if (!commandAvailable(commandId, execution)) return false;
  useCommandBindingsStore.getState().pushRecent(commandId);
  try {
    await command.execute(execution);
  } catch {
    /* unavailable / noop — never throw to callers */
  }
  return true;
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented) return;
  if (event.isComposing) return;

  const chord = chordFromEvent(event);
  if (!chord) return;

  if (useCommandPaletteStore.getState().open) {
    // Palette owns its own keyboard navigation except for global close via Escape dismiss.
    if (!(chord.code === "Escape" && !chord.ctrlOrMeta && !chord.alt && !chord.shift)) {
      return;
    }
  }

  if (chord.code === "Escape" && !chord.ctrlOrMeta && !chord.alt && !chord.shift) {
    if (runDismissStack()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  }

  const overrides = useCommandBindingsStore.getState().overrides;
  const platform = detectPlatform();
  const index = buildChordIndex(overrides, platform, { forExecution: true });
  const candidates = index.get(chordKey(chord)) ?? [];
  if (candidates.length === 0) return;

  const ctx = buildExecutionContext(event);
  const inInput = isEditableTarget(event.target);
  const commandId = pickCandidate(candidates, ctx, inInput, event);
  if (!commandId) return;

  const command = getCommand(commandId);
  if (!command) return;
  if (command.preventDefault !== false) event.preventDefault();
  if (command.stopPropagation) event.stopPropagation();
  void runCommand(commandId, ctx);
}

export function startCommandListener(): () => void {
  if (listening) return () => undefined;
  listening = true;
  useCommandBindingsStore.getState().hydrate();
  window.addEventListener("keydown", handleKeyDown, true);
  return () => {
    window.removeEventListener("keydown", handleKeyDown, true);
    listening = false;
  };
}

export function peekEffectiveBinding(commandId: string) {
  const command = getCommand(commandId);
  if (!command) return null;
  return effectiveChord(command, useCommandBindingsStore.getState().overrides);
}

export function getRegisteredCommandCount(): number {
  return listCommands().length;
}

export function isCommandRunnable(commandId: string): boolean {
  const machine = useSettingsStore.getState().machine;
  const ctx: CommandExecutionContext = {
    platform: detectPlatform(),
    developerMode: Boolean(machine?.developerMode),
    activeContexts: new Set(sortContextsByPriority(["global"])),
  };
  return commandAvailable(commandId, ctx);
}
