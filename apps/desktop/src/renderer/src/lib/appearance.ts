import type { MachineSettings } from "../../../preload/bridge-types.js";

let systemThemeListener: (() => void) | null = null;

const ACCENT_PRESETS: Record<string, { brand: string; hover: string; muted: string }> = {
  "#f97316": { brand: "249 115 22", hover: "251 146 60", muted: "67 40 24" },
  "#5b7cfa": { brand: "91 124 250", hover: "109 140 255", muted: "42 51 80" },
  "#22c55e": { brand: "34 197 94", hover: "74 222 128", muted: "20 83 45" },
  "#e0407e": { brand: "224 64 126", hover: "244 114 182", muted: "80 24 48" },
  "#8b5cf6": { brand: "139 92 246", hover: "167 139 250", muted: "46 16 101" },
};

function hexToRgbTriplet(hex: string): string {
  const preset = ACCENT_PRESETS[hex.toLowerCase()];
  if (preset) return preset.brand;
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return ACCENT_PRESETS["#f97316"]!.brand;
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

function applyAccent(hex: string): void {
  const preset = ACCENT_PRESETS[hex.toLowerCase()];
  const root = document.documentElement;
  root.style.setProperty("--color-brand", preset?.brand ?? hexToRgbTriplet(hex));
  root.style.setProperty("--color-brand-hover", preset?.hover ?? hexToRgbTriplet(hex));
  root.style.setProperty("--color-brand-muted", preset?.muted ?? "67 40 24");
}

export function applyAppearance(settings: MachineSettings): void {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const dark =
    settings.appearance === "dark" ||
    (settings.appearance === "system" && media.matches);

  root.classList.toggle("dark", dark);
  root.dataset.theme = dark ? "dark" : "light";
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
  root.dataset.colorBlind = settings.colorBlindFilter;
  root.style.setProperty("--font-scale", String(settings.fontScale));
  root.style.setProperty("--interface-zoom", String(settings.interfaceZoom));
  applyAccent(settings.accentColor);

  systemThemeListener?.();
  systemThemeListener = null;
  if (settings.appearance === "system") {
    const listener = () => {
      root.classList.toggle("dark", media.matches);
      root.dataset.theme = media.matches ? "dark" : "light";
    };
    media.addEventListener("change", listener);
    systemThemeListener = () => media.removeEventListener("change", listener);
  }
}
