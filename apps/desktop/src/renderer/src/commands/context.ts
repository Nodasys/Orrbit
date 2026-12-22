import type { CommandContextId } from "./types.js";
import { CONTEXT_PRIORITY } from "./types.js";

function asElement(target: EventTarget | null): {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
} | null {
  if (!target || typeof target !== "object") return null;
  return target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (typeof el.closest === "function") {
    if (
      el.closest(
        "[contenteditable='true'], [contenteditable=''], .orrbit-composer-input, .ProseMirror",
      )
    ) {
      return true;
    }
  }
  return false;
}

export function isComposerTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el || typeof el.closest !== "function") return false;
  return Boolean(
    el.closest(".orrbit-composer-input, .orrbit-composer-shell, [data-orrbit-composer]"),
  );
}

/** Resolve active contexts from DOM + app flags. */
export function resolveActiveContexts(input: {
  developerMode: boolean;
  settingsOpen: boolean;
  modalOpen: boolean;
  overlayOpen: boolean;
  dmView: boolean;
  messageSelected: boolean;
  inCall?: boolean;
  eventTarget: EventTarget | null;
}): Set<CommandContextId> {
  const active = new Set<CommandContextId>(["global"]);
  if (input.developerMode) active.add("developer");
  if (input.settingsOpen) active.add("settings");
  if (input.dmView) active.add("directMessages");
  if (input.modalOpen) active.add("modal");
  if (input.overlayOpen) active.add("overlay");
  if (input.messageSelected) active.add("messageSelected");
  if (input.inCall) active.add("call");
  if (isComposerTarget(input.eventTarget)) {
    active.add("composer");
    active.add("textInput");
  } else if (isEditableTarget(input.eventTarget)) {
    active.add("textInput");
  } else {
    active.add("messageList");
  }
  return active;
}

export function contextsOverlap(a: CommandContextId[], b: CommandContextId[]): boolean {
  return a.some((ctx) => b.includes(ctx));
}

/** Sort contexts by priority (highest first). */
export function sortContextsByPriority(contexts: Iterable<CommandContextId>): CommandContextId[] {
  return [...contexts].sort(
    (left, right) => CONTEXT_PRIORITY.indexOf(right) - CONTEXT_PRIORITY.indexOf(left),
  );
}
