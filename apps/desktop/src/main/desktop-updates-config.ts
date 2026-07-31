import type { DesktopUpdateChannel } from "./desktop-updates-policy.js";

const CHANNELS = new Set<DesktopUpdateChannel>(["stable", "beta", "development"]);

export interface DesktopReleaseConfig {
  feedUrl?: string;
  feeds?: Partial<Record<DesktopUpdateChannel, string>>;
  publicKeyPem?: string;
  trustedOrigins?: string[];
  allowDevelopmentChannel?: boolean;
  allowUnsignedAuthenticodeChannels?: DesktopUpdateChannel[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function parseDesktopReleaseConfig(value: unknown): DesktopReleaseConfig | null {
  if (!isRecord(value)) return null;
  if (value.feedUrl !== undefined && !validUrl(value.feedUrl)) return null;
  if (value.publicKeyPem !== undefined && typeof value.publicKeyPem !== "string") return null;
  if (
    value.allowDevelopmentChannel !== undefined &&
    typeof value.allowDevelopmentChannel !== "boolean"
  ) {
    return null;
  }

  let feeds: DesktopReleaseConfig["feeds"];
  if (value.feeds !== undefined) {
    if (!isRecord(value.feeds)) return null;
    feeds = {};
    for (const [channel, url] of Object.entries(value.feeds)) {
      if (!CHANNELS.has(channel as DesktopUpdateChannel) || !validUrl(url)) return null;
      feeds[channel as DesktopUpdateChannel] = url;
    }
  }

  let trustedOrigins: string[] | undefined;
  if (value.trustedOrigins !== undefined) {
    if (!Array.isArray(value.trustedOrigins)) return null;
    trustedOrigins = [];
    for (const origin of value.trustedOrigins) {
      if (!validUrl(origin)) return null;
      const url = new URL(origin);
      if (`${url.origin}/` !== url.toString()) return null;
      trustedOrigins.push(url.origin);
    }
  }

  let allowUnsignedAuthenticodeChannels: DesktopUpdateChannel[] | undefined;
  if (value.allowUnsignedAuthenticodeChannels !== undefined) {
    if (!Array.isArray(value.allowUnsignedAuthenticodeChannels)) return null;
    allowUnsignedAuthenticodeChannels = [];
    for (const channel of value.allowUnsignedAuthenticodeChannels) {
      if (!CHANNELS.has(channel as DesktopUpdateChannel) || channel !== "development") return null;
      if (!allowUnsignedAuthenticodeChannels.includes(channel)) {
        allowUnsignedAuthenticodeChannels.push(channel);
      }
    }
    if (allowUnsignedAuthenticodeChannels.length > 0 && value.allowDevelopmentChannel !== true) {
      return null;
    }
  }

  return {
    feedUrl: value.feedUrl as string | undefined,
    feeds,
    publicKeyPem: value.publicKeyPem as string | undefined,
    trustedOrigins,
    allowDevelopmentChannel: value.allowDevelopmentChannel as boolean | undefined,
    allowUnsignedAuthenticodeChannels,
  };
}

export function desktopUpdateTrustPolicy(
  channel: DesktopUpdateChannel,
  config: DesktopReleaseConfig | null,
  packaged: boolean,
  platform: NodeJS.Platform,
): { requireSignature: boolean; requireAuthenticode: boolean } {
  const unsignedInternal =
    channel === "development" &&
    config?.allowDevelopmentChannel === true &&
    config.allowUnsignedAuthenticodeChannels?.includes("development") === true;
  return {
    requireSignature: packaged,
    requireAuthenticode: packaged && platform === "win32" && !unsignedInternal,
  };
}
