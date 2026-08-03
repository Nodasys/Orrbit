export function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value);
  return Math.min(max, Math.max(min, Number.isFinite(number) ? number : fallback));
}

export function safeVideoQuality(value: unknown): "data-saver" | "auto" | "720p" | "1080p" {
  return value === "data-saver" || value === "720p" || value === "1080p" ? value : "auto";
}
