import { isIP } from "node:net";

/**
 * Address of the real client. Behind a proxy every connection comes from the proxy, so limits
 * "per address" would be shared by all users. The last X-Forwarded-For entry is the one the
 * trusted proxy added itself; earlier ones are whatever the client sent.
 */
export function clientAddress(
  peerAddress: string,
  forwardedFor: string | string[] | undefined,
  trustProxy: boolean,
): string {
  if (!trustProxy || !forwardedFor) return peerAddress;
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor;
  const last = header.split(",").at(-1)?.trim() ?? "";
  return isIP(last) ? last : peerAddress;
}
