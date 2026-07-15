export type SendPolicyPhase =
  | "initializing"
  | "connected"
  | "degraded"
  | "disconnected"
  | "reconnecting"
  | "authenticating"
  | "synchronizing"
  | "offline"
  | "failed";

export function canSendMessages(phase: SendPolicyPhase, apiReachable: boolean): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  if (!apiReachable) return false;
  if (phase === "connected" || phase === "degraded") return true;
  if (phase === "failed" || phase === "reconnecting" || phase === "disconnected") return true;
  return false;
}
