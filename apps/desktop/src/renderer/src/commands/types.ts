/** Normalized keyboard chord — portable across platforms. */

export type CommandCategory =
  | "application"
  | "navigation"
  | "search"
  | "conversation"
  | "composer"
  | "message"
  | "view"
  | "status"
  | "call"
  | "developer"
  | "settings";

export type CommandContextId =
  | "global"
  | "modal"
  | "composer"
  | "textInput"
  | "messageList"
  | "messageSelected"
  | "settings"
  | "directMessages"
  | "call"
  | "developer"
  | "overlay";

/** Higher index = higher priority when resolving which context wins. */
export const CONTEXT_PRIORITY: CommandContextId[] = [
  "global",
  "settings",
  "directMessages",
  "developer",
  "call",
  "messageList",
  "messageSelected",
  "textInput",
  "composer",
  "overlay",
  "modal",
];

export interface KeyChord {
  /** Physical key from KeyboardEvent.code when possible (e.g. KeyK, Digit1, Escape). */
  code: string;
  ctrlOrMeta: boolean;
  shift: boolean;
  alt: boolean;
}

export type PlatformBindings = {
  default: KeyChord | KeyChord[] | null;
  mac?: KeyChord | KeyChord[] | null;
  win?: KeyChord | KeyChord[] | null;
  linux?: KeyChord | KeyChord[] | null;
};

export interface CommandExecutionContext {
  platform: "win" | "mac" | "linux";
  developerMode: boolean;
  activeContexts: Set<CommandContextId>;
  event?: KeyboardEvent;
}

export interface CommandDefinition {
  id: string;
  labelKey: string;
  descriptionKey?: string;
  category: CommandCategory;
  defaultBindings: PlatformBindings;
  /** Contexts where this binding may fire. Empty = global only via "global". */
  contexts: CommandContextId[];
  customizable: boolean;
  paletteVisible: boolean;
  keywords?: string[];
  /** When true, may run even while focus is in an editable field. */
  allowInInput?: boolean;
  preventDefault?: boolean;
  stopPropagation?: boolean;
  /** When false, ignore keydown.repeat (default false = ignore repeats). */
  allowRepeat?: boolean;
  /**
   * Binding is shown in settings/hints, but the focused component owns keydown
   * (e.g. composer Enter with mention menus). Central listener skips these.
   */
  deferToTarget?: boolean;
  /**
   * Shortcut is owned by Electron main (e.g. DevTools). Shown in settings; listener skips.
   */
  handledByElectron?: boolean;
  requiresDeveloperMode?: boolean;
  featureFlag?: string;
  unavailableReasonKey?: string;
  isAvailable?: (ctx: CommandExecutionContext) => boolean;
  execute: (ctx: CommandExecutionContext) => void | Promise<void>;
}

export interface CommandBindingOverride {
  commandId: string;
  /** null = user cleared the shortcut */
  chord: KeyChord | null;
}

export const COMMAND_BINDINGS_SCHEMA_VERSION = 1;

export interface CommandBindingsDocument {
  version: number;
  overrides: CommandBindingOverride[];
}
