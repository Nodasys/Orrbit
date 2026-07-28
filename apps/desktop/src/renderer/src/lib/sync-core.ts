export function classifySyncSequence(
  current: bigint,
  incoming: bigint,
): "duplicate" | "next" | "gap" {
  if (incoming <= current) return "duplicate";
  return incoming === current + 1n ? "next" : "gap";
}
