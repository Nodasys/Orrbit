import { type UpdateChannel, type UpdateManifest, updateManifestSchema } from "@orrbit/shared";
import { config } from "../config.js";
import { logger } from "../logger.js";
import type { ManifestProvider } from "./provider.js";

export class HttpManifestProvider implements ManifestProvider {
  readonly source = "http";

  constructor(private readonly manifestUrl = config.manifestUrl) {}

  async fetchManifest(channel: UpdateChannel): Promise<UpdateManifest | null> {
    if (!this.manifestUrl) {
      logger.warn("UPDATE_MANIFEST_URL is not configured");
      return null;
    }

    const url = new URL(this.manifestUrl);
    url.searchParams.set("channel", channel);
    url.searchParams.set("architecture", config.architecture);

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      throw new Error(`Manifest fetch failed with status ${response.status}`);
    }

    const body = await response.json();
    const parsed = updateManifestSchema.parse(body);
    if (parsed.channel !== channel) {
      logger.warn("Remote manifest channel mismatch", {
        expected: channel,
        actual: parsed.channel,
      });
      return null;
    }

    logger.info("Fetched remote manifest", { version: parsed.version, url: url.toString() });
    return parsed;
  }
}
