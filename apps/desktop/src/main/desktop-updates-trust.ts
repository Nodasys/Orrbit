import { extname } from "node:path";

export function trustedPackageUrl(input: {
  raw: string;
  feed: string;
  packaged: boolean;
  platform: NodeJS.Platform;
  trustedOrigins?: string[];
}): string | null {
  try {
    const url = new URL(input.raw);
    const feedUrl = new URL(input.feed);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) {
      return null;
    }
    if (input.packaged && url.protocol !== "https:") return null;
    if (
      url.origin !== feedUrl.origin &&
      !(input.trustedOrigins ?? []).includes(url.origin)
    ) {
      return null;
    }
    if (
      input.packaged &&
      input.platform === "win32" &&
      extname(url.pathname).toLowerCase() !== ".exe"
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}
