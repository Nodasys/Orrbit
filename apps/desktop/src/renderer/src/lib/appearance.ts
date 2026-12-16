import type { AppearanceMode, MachineSettings } from "../../../preload/bridge-types.js";
import {
  ACCENT_PRESETS,
  applyBorderIntensity,
  getThemeTokens,
  isSafeAccent,
  isThemeId,
  type ThemeId,
  type ThemeTokens,
} from "./themes.js";

const APPEARANCE_LOCAL_KEY = "orrbit.appearance";

let systemThemeListener: (() => void) | null = null;

/** Survive stale Electron main (pre-theme-expand sanitize only allowed light/dark/system). */
export function persistAppearanceLocal(appearance: AppearanceMode): void {
  try {
    localStorage.setItem(APPEARANCE_LOCAL_KEY, appearance);
  } catch {
    /* ignore quota / private mode */
  }
}

export function readAppearanceLocal(): AppearanceMode | null {
  try {
    const value = localStorage.getItem(APPEARANCE_LOCAL_KEY);
    return isThemeId(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Prefer an extended theme kept in localStorage when machine settings still
 * only reflect legacy light/dark/system (main process not restarted yet).
 */
export function coalesceAppearance(machineAppearance: AppearanceMode): AppearanceMode {
  const local = readAppearanceLocal();
  if (!local) return machineAppearance;
  const machineLegacy =
    machineAppearance === "system" || machineAppearance === "light" || machineAppearance === "dark";
  const localExtended = local !== "system" && local !== "light" && local !== "dark";
  if (machineLegacy && localExtended) return local;
  return machineAppearance;
}

export function withCoalescedAppearance(settings: MachineSettings): MachineSettings {
  const appearance = coalesceAppearance(settings.appearance);
  return appearance === settings.appearance ? settings : { ...settings, appearance };
}

const TOKEN_CSS: Record<keyof Omit<ThemeTokens, "scheme">, string> = {
  bg: "--color-bg",
  bgRaised: "--color-bg-raised",
  bgPanel: "--color-bg-panel",
  bgHover: "--color-bg-hover",
  bgSidebar: "--color-bg-sidebar",
  border: "--color-border",
  borderSubtle: "--color-border-subtle",
  brand: "--color-brand",
  brandHover: "--color-brand-hover",
  brandMuted: "--color-brand-muted",
  brandFg: "--color-brand-fg",
  content: "--color-content",
  contentMuted: "--color-content-muted",
  contentFaint: "--color-content-faint",
  selected: "--color-selected",
  selectedFg: "--color-selected-fg",
  danger: "--color-danger",
  dangerMuted: "--color-danger-muted",
  dangerFg: "--color-danger-fg",
  success: "--color-success",
  warning: "--color-warning",
  unread: "--color-unread",
  overlay: "--color-overlay",
  shadow: "--color-shadow",
};

function applyTokens(tokens: ThemeTokens): void {
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(TOKEN_CSS)) {
    root.style.setProperty(cssVar, tokens[key as keyof typeof TOKEN_CSS]);
  }
  root.style.setProperty("--shadow-color", `rgb(${tokens.shadow} / 0.35)`);
  root.dataset.scheme = tokens.scheme;
  root.classList.toggle("dark", tokens.scheme === "dark");
  root.dataset.theme = tokens.scheme;
  syncTitleBar(tokens);
}

function rgbToHex(triplet: string): string {
  return `#${triplet
    .split(" ")
    .map((part) => Number(part).toString(16).padStart(2, "0"))
    .join("")}`;
}

let lastTitleBar = "";

/** Native caption buttons sit on the tab strip: paint them with the strip's colors. */
function syncTitleBar(tokens: ThemeTokens): void {
  const colors = { color: rgbToHex(tokens.bgSidebar), symbolColor: rgbToHex(tokens.contentMuted) };
  const key = `${colors.color}${colors.symbolColor}`;
  if (key === lastTitleBar) return;
  lastTitleBar = key;
  // Optional: an older preload (main not restarted) has no title bar bridge.
  void window.orrbit?.desktop?.setTitleBarColors?.(colors).catch(() => undefined);
}

function withAccent(tokens: ThemeTokens, accentHex: string): ThemeTokens {
  // Default orange keeps each theme’s own designed accent (Ocean, Forest, …).
  if (accentHex.toLowerCase() === "#f97316") return tokens;
  const preset = ACCENT_PRESETS[accentHex.toLowerCase()];
  if (!preset) return tokens;
  const muted = tokens.scheme === "light" ? preset.mutedLight : preset.mutedDark;
  return {
    ...tokens,
    brand: preset.brand,
    brandHover: preset.hover,
    brandMuted: muted,
    brandFg: preset.fg,
    selected: muted,
    selectedFg: tokens.scheme === "light" ? tokens.content : tokens.selectedFg,
    unread: preset.brand,
  };
}

function paint(settings: MachineSettings, prefersDark: boolean): void {
  const appearance = settings.appearance as ThemeId;
  let tokens = getThemeTokens(appearance, prefersDark);
  const accent = isSafeAccent(settings.accentColor) ? settings.accentColor : "#f97316";
  tokens = withAccent(tokens, accent);
  const borders = applyBorderIntensity(tokens, settings.borderIntensity ?? "normal");
  tokens = { ...tokens, ...borders };

  if (settings.highContrast) {
    tokens = {
      ...tokens,
      border: tokens.scheme === "light" ? "30 30 30" : "180 180 180",
      contentMuted: tokens.scheme === "light" ? "30 30 30" : "230 230 230",
      contentFaint: tokens.scheme === "light" ? "50 50 50" : "200 200 200",
    };
  }

  applyTokens(tokens);
}

export function applyAppearance(settings: MachineSettings): void {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");

  paint(settings, media.matches);

  root.classList.toggle("high-contrast", settings.highContrast);
  root.classList.toggle("reduce-motion", settings.reducedMotion || settings.disableAnimations);
  root.classList.toggle("focus-visible-strong", settings.focusIndicators);
  root.classList.toggle("dyslexia-font", settings.dyslexiaFont);
  root.classList.toggle("no-rounded", !settings.roundedCorners);
  root.classList.toggle("reduced-transparency", settings.reducedTransparency);
  root.classList.toggle("hide-avatars", !settings.showAvatars);
  root.classList.toggle("hide-timestamps", !settings.showTimestamps);
  root.classList.toggle("hide-member-list", !settings.showMemberList);
  root.classList.toggle("message-density-compact", settings.messageDensity === "compact");
  root.classList.toggle("sidebar-compact", settings.sidebarSize === "compact");
  root.classList.toggle("sidebar-wide", settings.sidebarSize === "wide");
  root.dataset.appearance = settings.appearance;
  root.dataset.borderIntensity = settings.borderIntensity ?? "normal";
  root.dataset.colorBlind = settings.colorBlindFilter;
  root.style.setProperty("--font-scale", String(settings.fontScale));
  root.style.setProperty("--interface-zoom", String(settings.interfaceZoom));

  systemThemeListener?.();
  systemThemeListener = null;
  if (settings.appearance === "system") {
    const listener = () => paint(settings, media.matches);
    media.addEventListener("change", listener);
    systemThemeListener = () => media.removeEventListener("change", listener);
  }
}
