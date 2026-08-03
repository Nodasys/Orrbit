import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import {
  bindingsForPlatform,
  buildChordIndex,
  chordKey,
  effectiveChord,
  exportBindingsDocument,
  findConflicts,
  migrateOverrides,
  parseBindingsDocument,
} from "./bindings.js";
import { contextsOverlap, isEditableTarget, resolveActiveContexts } from "./context.js";
import { pushDismissHandler, runDismissStack } from "./dismiss.js";
import { fuzzyScore } from "./fuzzy.js";
import { chord, chordsEqual, formatChord, normalizeChord } from "./keys.js";
import {
  clearCommands,
  getCommand,
  listCommands,
  registerCommand,
  registerCommands,
} from "./registry.js";
import type { CommandDefinition } from "./types.js";

function stub(id: string, partial: Partial<CommandDefinition> = {}): CommandDefinition {
  return {
    id,
    labelKey: `commands.${id}.label`,
    category: "application",
    defaultBindings: { default: chord("KeyA") },
    contexts: ["global"],
    customizable: true,
    paletteVisible: true,
    execute: () => undefined,
    ...partial,
  };
}

describe("command registry", () => {
  beforeEach(() => clearCommands());

  test("registers and lists commands", () => {
    registerCommand(stub("app.openSettings"));
    assert.equal(listCommands().length, 1);
    assert.equal(getCommand("app.openSettings")?.id, "app.openSettings");
  });

  test("rejects duplicate command ids", () => {
    registerCommand(stub("app.openSettings"));
    assert.throws(() => registerCommand(stub("app.openSettings")), /Duplicate/);
  });

  test("labels do not affect identity", () => {
    registerCommand(stub("app.openSettings", { labelKey: "any.label" }));
    assert.equal(getCommand("app.openSettings")?.id, "app.openSettings");
  });
});

describe("keys", () => {
  test("formats platform labels", () => {
    const binding = chord("KeyK", { ctrlOrMeta: true });
    assert.match(formatChord(binding, "win"), /Ctrl/);
    assert.match(formatChord(binding, "linux"), /Ctrl/);
    assert.match(formatChord(binding, "mac"), /⌘/);
  });

  test("normalizes chords", () => {
    const a = normalizeChord({ code: "KeyK", ctrlOrMeta: true, shift: false, alt: false });
    const b = chord("KeyK", { ctrlOrMeta: true });
    assert.ok(chordsEqual(a, b));
  });
});

describe("bindings and conflicts", () => {
  beforeEach(() => clearCommands());

  test("detects same-context conflicts", () => {
    registerCommands([
      stub("a", {
        defaultBindings: { default: chord("KeyX", { ctrlOrMeta: true }) },
        contexts: ["global"],
      }),
      stub("b", {
        defaultBindings: { default: null },
        contexts: ["global"],
      }),
    ]);
    const conflicts = findConflicts("b", chord("KeyX", { ctrlOrMeta: true }), []);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0]?.commandId, "a");
  });

  test("allows exclusive-context reuse", () => {
    registerCommands([
      stub("reply", {
        defaultBindings: { default: chord("KeyR") },
        contexts: ["messageSelected"],
      }),
      stub("other", {
        defaultBindings: { default: null },
        contexts: ["composer"],
      }),
    ]);
    const conflicts = findConflicts("other", chord("KeyR"), []);
    assert.equal(conflicts.length, 0);
  });

  test("parse/export round-trip", () => {
    const doc = exportBindingsDocument([
      { commandId: "app.openSettings", chord: chord("KeyS", { ctrlOrMeta: true }) },
    ]);
    const parsed = parseBindingsDocument(JSON.parse(JSON.stringify(doc)));
    assert.equal(parsed.version, 1);
    assert.equal(parsed.overrides[0]?.commandId, "app.openSettings");
  });

  test("migrate drops unknown ids", () => {
    registerCommand(stub("app.openSettings", { defaultBindings: { default: null } }));
    const migrated = migrateOverrides([
      { commandId: "gone.command", chord: chord("KeyZ") },
      { commandId: "app.openSettings", chord: chord("KeyS") },
    ]);
    assert.equal(migrated.length, 1);
    assert.equal(migrated[0]?.commandId, "app.openSettings");
  });

  test("execution index skips deferToTarget", () => {
    registerCommands([
      stub("composer.send", {
        defaultBindings: { default: chord("Enter") },
        deferToTarget: true,
      }),
      stub("app.openSettings", {
        defaultBindings: { default: chord("Comma", { ctrlOrMeta: true }) },
      }),
    ]);
    const index = buildChordIndex([], "win", { forExecution: true });
    assert.equal(index.has(chordKey(chord("Enter"))), false);
    assert.ok(index.has(chordKey(chord("Comma", { ctrlOrMeta: true }))));
  });

  test("platform bindings", () => {
    const bindings = bindingsForPlatform(
      {
        default: chord("KeyK", { ctrlOrMeta: true }),
        mac: chord("KeyP", { ctrlOrMeta: true }),
      },
      "mac",
    );
    assert.equal(bindings[0]?.code, "KeyP");
  });

  test("effectiveChord respects overrides", () => {
    const command = stub("app.openSettings", {
      defaultBindings: { default: chord("Comma", { ctrlOrMeta: true }) },
    });
    registerCommand(command);
    assert.equal(effectiveChord(command, [{ commandId: "app.openSettings", chord: null }]), null);
    assert.equal(
      effectiveChord(command, [
        { commandId: "app.openSettings", chord: chord("KeyO", { ctrlOrMeta: true }) },
      ])?.code,
      "KeyO",
    );
  });
});

describe("context", () => {
  test("detects editable targets", () => {
    const input = { tagName: "TEXTAREA", isContentEditable: false, closest: () => null };
    assert.equal(isEditableTarget(input as unknown as EventTarget), true);
  });

  test("composer takes priority over message list", () => {
    const active = resolveActiveContexts({
      developerMode: false,
      settingsOpen: false,
      modalOpen: false,
      overlayOpen: false,
      dmView: false,
      messageSelected: true,
      eventTarget: {
        tagName: "DIV",
        isContentEditable: false,
        closest: (sel: string) => (String(sel).includes("composer") ? {} : null),
      } as unknown as EventTarget,
    });
    assert.ok(active.has("composer"));
    assert.ok(active.has("messageSelected"));
  });

  test("contextsOverlap", () => {
    assert.equal(contextsOverlap(["global"], ["composer"]), false);
    assert.equal(contextsOverlap(["global", "composer"], ["composer"]), true);
  });
});

describe("dismiss stack", () => {
  test("runs top handler first", () => {
    const order: number[] = [];
    const a = pushDismissHandler(() => {
      order.push(1);
      return false;
    });
    const b = pushDismissHandler(() => {
      order.push(2);
      return true;
    });
    assert.equal(runDismissStack(), true);
    assert.deepEqual(order, [2]);
    a();
    b();
  });
});

describe("fuzzy search", () => {
  test("scores subsequence matches", () => {
    assert.ok(fuzzyScore("set", "Open Settings") > 0);
    assert.equal(fuzzyScore("zzz", "Open Settings"), 0);
  });
});
