/** Semantic RGB triplets ("r g b") consumed by CSS variables / Tailwind. */

export type ThemeId =
  | "system"
  | "dark"
  | "light"
  | "midnight"
  | "oled"
  | "soft-dark"
  | "dimmed"
  | "warm-dark"
  | "high-contrast-dark"
  | "high-contrast-light"
  | "ocean"
  | "forest"
  | "purple"
  | "rose"
  | "amber";

export interface ThemeTokens {
  bg: string;
  bgRaised: string;
  bgPanel: string;
  bgHover: string;
  bgSidebar: string;
  border: string;
  borderSubtle: string;
  brand: string;
  brandHover: string;
  brandMuted: string;
  brandFg: string;
  content: string;
  contentMuted: string;
  contentFaint: string;
  selected: string;
  selectedFg: string;
  danger: string;
  dangerMuted: string;
  dangerFg: string;
  success: string;
  warning: string;
  unread: string;
  overlay: string;
  shadow: string;
  scheme: "dark" | "light";
}

export interface ThemeDefinition {
  id: Exclude<ThemeId, "system">;
  labelKey: string;
  label: string;
  tokens: ThemeTokens;
}

const darkBase: ThemeTokens = {
  bg: "11 13 18",
  bgRaised: "18 21 28",
  bgPanel: "22 26 34",
  bgHover: "28 33 43",
  bgSidebar: "15 18 24",
  border: "42 48 62",
  borderSubtle: "30 35 46",
  brand: "234 88 12",
  brandHover: "249 115 22",
  brandMuted: "67 40 24",
  brandFg: "255 255 255",
  content: "230 233 239",
  contentMuted: "154 164 178",
  contentFaint: "107 116 130",
  selected: "67 40 24",
  selectedFg: "255 237 213",
  danger: "239 68 68",
  dangerMuted: "60 20 28",
  dangerFg: "254 226 226",
  success: "34 197 94",
  warning: "245 158 11",
  unread: "234 88 12",
  overlay: "0 0 0",
  shadow: "0 0 0",
  scheme: "dark",
};

/** Improved light palette — layered surfaces, softer borders, readable muted text. */
const lightBase: ThemeTokens = {
  bg: "243 245 249",
  bgRaised: "255 255 255",
  bgPanel: "248 250 252",
  bgHover: "232 236 243",
  bgSidebar: "236 239 245",
  border: "214 220 230",
  borderSubtle: "226 231 239",
  brand: "234 88 12",
  brandHover: "194 65 12",
  brandMuted: "255 237 213",
  brandFg: "255 255 255",
  content: "24 33 47",
  contentMuted: "71 85 105",
  contentFaint: "100 116 139",
  selected: "255 237 213",
  selectedFg: "154 52 18",
  danger: "220 38 38",
  dangerMuted: "254 226 226",
  dangerFg: "127 29 29",
  success: "22 163 74",
  warning: "217 119 6",
  unread: "234 88 12",
  overlay: "15 23 42",
  shadow: "15 23 42",
  scheme: "light",
};

export const THEME_DEFINITIONS: ThemeDefinition[] = [
  {
    id: "dark",
    labelKey: "settings.themes.dark",
    label: "Dark",
    tokens: darkBase,
  },
  {
    id: "light",
    labelKey: "settings.themes.light",
    label: "Light",
    tokens: lightBase,
  },
  {
    id: "midnight",
    labelKey: "settings.themes.midnight",
    label: "Midnight",
    tokens: {
      ...darkBase,
      bg: "8 10 22",
      bgRaised: "14 16 34",
      bgPanel: "18 21 42",
      bgHover: "26 30 56",
      bgSidebar: "10 12 28",
      border: "38 44 78",
      borderSubtle: "26 30 54",
      brand: "99 102 241",
      brandHover: "129 140 248",
      brandMuted: "49 46 129",
      brandFg: "255 255 255",
      selected: "49 46 129",
      selectedFg: "224 231 255",
      unread: "129 140 248",
    },
  },
  {
    id: "oled",
    labelKey: "settings.themes.oled",
    label: "OLED Black",
    tokens: {
      ...darkBase,
      bg: "0 0 0",
      bgRaised: "10 10 10",
      bgPanel: "14 14 14",
      bgHover: "24 24 24",
      bgSidebar: "0 0 0",
      border: "36 36 36",
      borderSubtle: "24 24 24",
      content: "245 245 245",
      contentMuted: "168 168 168",
      contentFaint: "112 112 112",
    },
  },
  {
    id: "soft-dark",
    labelKey: "settings.themes.softDark",
    label: "Soft Dark",
    tokens: {
      ...darkBase,
      bg: "28 30 36",
      bgRaised: "36 39 46",
      bgPanel: "42 45 54",
      bgHover: "52 56 66",
      bgSidebar: "32 34 41",
      border: "58 63 74",
      borderSubtle: "48 52 62",
      content: "236 238 242",
      contentMuted: "170 176 188",
      contentFaint: "130 136 148",
    },
  },
  {
    id: "dimmed",
    labelKey: "settings.themes.dimmed",
    label: "Dimmed",
    tokens: {
      ...darkBase,
      bg: "36 39 46",
      bgRaised: "44 48 56",
      bgPanel: "50 54 64",
      bgHover: "60 65 76",
      bgSidebar: "40 43 51",
      border: "68 74 86",
      borderSubtle: "56 61 72",
      content: "220 224 230",
      contentMuted: "160 166 178",
      contentFaint: "120 126 138",
      brandMuted: "74 48 28",
      selected: "74 48 28",
    },
  },
  {
    id: "warm-dark",
    labelKey: "settings.themes.warmDark",
    label: "Warm Dark",
    tokens: {
      ...darkBase,
      bg: "18 14 12",
      bgRaised: "28 22 18",
      bgPanel: "34 27 22",
      bgHover: "46 36 28",
      bgSidebar: "22 17 14",
      border: "58 46 36",
      borderSubtle: "42 34 28",
      brand: "234 88 12",
      brandHover: "251 146 60",
      brandMuted: "78 42 18",
      brandFg: "255 255 255",
      selected: "78 42 18",
      selectedFg: "255 237 213",
      content: "245 237 230",
      contentMuted: "180 164 148",
      contentFaint: "130 116 102",
    },
  },
  {
    id: "high-contrast-dark",
    labelKey: "settings.themes.highContrastDark",
    label: "High Contrast Dark",
    tokens: {
      ...darkBase,
      bg: "0 0 0",
      bgRaised: "12 12 12",
      bgPanel: "18 18 18",
      bgHover: "36 36 36",
      bgSidebar: "0 0 0",
      border: "180 180 180",
      borderSubtle: "120 120 120",
      content: "255 255 255",
      contentMuted: "230 230 230",
      contentFaint: "200 200 200",
      brand: "255 200 0",
      brandHover: "255 220 80",
      brandMuted: "80 40 0",
      brandFg: "0 0 0",
      selected: "80 40 0",
      selectedFg: "255 220 180",
      danger: "255 80 80",
      success: "80 220 120",
    },
  },
  {
    id: "high-contrast-light",
    labelKey: "settings.themes.highContrastLight",
    label: "High Contrast Light",
    tokens: {
      ...lightBase,
      bg: "255 255 255",
      bgRaised: "255 255 255",
      bgPanel: "250 250 250",
      bgHover: "235 235 235",
      bgSidebar: "245 245 245",
      border: "30 30 30",
      borderSubtle: "80 80 80",
      content: "0 0 0",
      contentMuted: "30 30 30",
      contentFaint: "50 50 50",
      brand: "180 50 0",
      brandHover: "140 30 0",
      brandMuted: "255 220 190",
      selected: "255 220 190",
      selectedFg: "100 30 0",
      danger: "160 0 0",
      success: "0 110 40",
    },
  },
  {
    id: "ocean",
    labelKey: "settings.themes.ocean",
    label: "Ocean",
    tokens: {
      ...darkBase,
      bg: "8 18 28",
      bgRaised: "12 28 42",
      bgPanel: "16 36 52",
      bgHover: "24 48 68",
      bgSidebar: "10 22 34",
      border: "32 64 88",
      borderSubtle: "22 46 64",
      brand: "56 189 248",
      brandHover: "125 211 252",
      brandMuted: "12 74 110",
      brandFg: "8 18 28",
      selected: "12 74 110",
      selectedFg: "186 230 253",
      unread: "56 189 248",
    },
  },
  {
    id: "forest",
    labelKey: "settings.themes.forest",
    label: "Forest",
    tokens: {
      ...darkBase,
      bg: "10 18 14",
      bgRaised: "16 28 20",
      bgPanel: "20 34 24",
      bgHover: "30 48 34",
      bgSidebar: "12 22 16",
      border: "40 64 48",
      borderSubtle: "28 46 34",
      brand: "74 222 128",
      brandHover: "134 239 172",
      brandMuted: "20 83 45",
      brandFg: "10 18 14",
      selected: "20 83 45",
      selectedFg: "187 247 208",
      unread: "74 222 128",
    },
  },
  {
    id: "purple",
    labelKey: "settings.themes.purple",
    label: "Purple",
    tokens: {
      ...darkBase,
      bg: "16 10 28",
      bgRaised: "26 16 42",
      bgPanel: "34 22 54",
      bgHover: "48 32 72",
      bgSidebar: "20 12 34",
      border: "68 48 96",
      borderSubtle: "48 34 72",
      brand: "192 132 252",
      brandHover: "216 180 254",
      brandMuted: "76 29 149",
      brandFg: "16 10 28",
      selected: "76 29 149",
      selectedFg: "243 232 255",
      unread: "192 132 252",
    },
  },
  {
    id: "rose",
    labelKey: "settings.themes.rose",
    label: "Rose",
    tokens: {
      ...darkBase,
      bg: "22 10 16",
      bgRaised: "34 16 26",
      bgPanel: "42 22 34",
      bgHover: "58 30 46",
      bgSidebar: "26 12 20",
      border: "84 40 62",
      borderSubtle: "58 30 46",
      brand: "225 29 72",
      brandHover: "251 113 133",
      brandMuted: "136 19 55",
      brandFg: "255 255 255",
      selected: "136 19 55",
      selectedFg: "255 228 230",
      unread: "251 113 133",
    },
  },
  {
    id: "amber",
    labelKey: "settings.themes.amber",
    label: "Amber",
    tokens: {
      ...darkBase,
      bg: "18 14 8",
      bgRaised: "30 24 12",
      bgPanel: "38 30 16",
      bgHover: "52 42 22",
      bgSidebar: "22 18 10",
      border: "78 60 28",
      borderSubtle: "54 42 20",
      brand: "251 191 36",
      brandHover: "252 211 77",
      brandMuted: "120 53 15",
      brandFg: "18 14 8",
      selected: "120 53 15",
      selectedFg: "254 243 199",
      unread: "251 191 36",
    },
  },
];

export const THEME_BY_ID = Object.fromEntries(
  THEME_DEFINITIONS.map((theme) => [theme.id, theme]),
) as Record<Exclude<ThemeId, "system">, ThemeDefinition>;

export const ALL_THEME_IDS: ThemeId[] = ["system", ...THEME_DEFINITIONS.map((t) => t.id)];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (ALL_THEME_IDS as string[]).includes(value);
}

/** Resolve stored preference to a concrete palette (System → dark/light). */
export function resolveThemeId(
  appearance: ThemeId,
  prefersDark: boolean,
): Exclude<ThemeId, "system"> {
  if (appearance === "system") return prefersDark ? "dark" : "light";
  return appearance;
}

export function getThemeTokens(
  appearance: ThemeId,
  prefersDark: boolean,
): ThemeTokens {
  const id = resolveThemeId(appearance, prefersDark);
  return THEME_BY_ID[id]?.tokens ?? darkBase;
}

/** Curated accents with verified light/dark fg contrast targets. */
export const ACCENT_PRESETS: Record<
  string,
  { brand: string; hover: string; mutedDark: string; mutedLight: string; fg: string }
> = {
  "#f97316": {
    brand: "234 88 12",
    hover: "249 115 22",
    mutedDark: "67 40 24",
    mutedLight: "255 237 213",
    fg: "255 255 255",
  },
  "#5b7cfa": {
    brand: "91 124 250",
    hover: "109 140 255",
    mutedDark: "42 51 80",
    mutedLight: "224 231 255",
    fg: "255 255 255",
  },
  "#22c55e": {
    brand: "34 197 94",
    hover: "74 222 128",
    mutedDark: "20 83 45",
    mutedLight: "220 252 231",
    fg: "255 255 255",
  },
  "#e0407e": {
    brand: "224 64 126",
    hover: "244 114 182",
    mutedDark: "80 24 48",
    mutedLight: "252 231 243",
    fg: "255 255 255",
  },
  "#8b5cf6": {
    brand: "139 92 246",
    hover: "167 139 250",
    mutedDark: "46 16 101",
    mutedLight: "237 233 254",
    fg: "255 255 255",
  },
  "#0ea5e9": {
    brand: "14 165 233",
    hover: "56 189 248",
    mutedDark: "12 74 110",
    mutedLight: "224 242 254",
    fg: "255 255 255",
  },
  "#f59e0b": {
    brand: "245 158 11",
    hover: "251 191 36",
    mutedDark: "120 53 15",
    mutedLight: "254 243 199",
    fg: "24 24 27",
  },
};

export const SAFE_ACCENT_OPTIONS = Object.keys(ACCENT_PRESETS);

export function isSafeAccent(hex: string): boolean {
  return Boolean(ACCENT_PRESETS[hex.toLowerCase()]);
}

export type BorderIntensity = "subtle" | "normal" | "strong";

export function applyBorderIntensity(
  tokens: ThemeTokens,
  intensity: BorderIntensity,
): Pick<ThemeTokens, "border" | "borderSubtle"> {
  if (intensity === "subtle") {
    return {
      border: tokens.borderSubtle,
      borderSubtle: tokens.borderSubtle,
    };
  }
  if (intensity === "strong") {
    // Blend toward content for stronger separation
    return {
      border: tokens.contentFaint,
      borderSubtle: tokens.border,
    };
  }
  return { border: tokens.border, borderSubtle: tokens.borderSubtle };
}

function channel(rgb: string): [number, number, number] {
  const [r, g, b] = rgb.split(/\s+/).map(Number);
  return [r ?? 0, g ?? 0, b ?? 0];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(channel(a));
  const l2 = relativeLuminance(channel(b));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** ponytail: WCAG AA body text target; run via ORRBIT_THEME_CHECK=1 or import assertThemeContrast. */
export function assertThemeContrast(themeId: Exclude<ThemeId, "system"> = "light"): void {
  const tokens = THEME_BY_ID[themeId].tokens;
  const body = contrastRatio(tokens.content, tokens.bg);
  const muted = contrastRatio(tokens.contentMuted, tokens.bg);
  const brandBtn = contrastRatio(tokens.brandFg, tokens.brand);
  const selected = contrastRatio(tokens.selectedFg, tokens.selected);
  if (body < 4.5) throw new Error(`${themeId}: content/bg contrast ${body.toFixed(2)} < 4.5`);
  if (muted < 3) throw new Error(`${themeId}: muted/bg contrast ${muted.toFixed(2)} < 3`);
  if (brandBtn < 3) throw new Error(`${themeId}: brandFg/brand contrast ${brandBtn.toFixed(2)} < 3`);
  if (selected < 3) throw new Error(`${themeId}: selected contrast ${selected.toFixed(2)} < 3`);
}

export function assertAllThemeContrast(): void {
  for (const theme of THEME_DEFINITIONS) assertThemeContrast(theme.id);
}
