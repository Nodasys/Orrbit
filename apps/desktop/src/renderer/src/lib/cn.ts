/** Tiny classnames helper (no external dependency). */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/** Deterministic accent color from a string (used for avatars). */
export function colorFromString(input: string): string {
  const palette = [
    "#5b7cfa",
    "#22c55e",
    "#e0771f",
    "#e0407e",
    "#8b5cf6",
    "#14b8a6",
    "#eab308",
  ];
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = input.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette[Math.abs(hash) % palette.length] as string;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p.charAt(0).toUpperCase()).join("") || "?";
}
