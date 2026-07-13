import { readFile } from "node:fs/promises";
import { updateManifestSchema, type UpdateChannel, type UpdateManifest } from "@orrbit/shared";
import { config } from "../config.js";
import { paths } from "../paths.js";
import { logger } from "../logger.js";
import type { ManifestProvider } from "./provider.js";

export class LocalManifestProvider implements ManifestProvider {
  readonly source = "local";

  constructor(private readonly manifestPath = config.manifestPath) {}

  async fetchManifest(channel: UpdateChannel): Promise<UpdateManifest | null> {
    const candidates = [this.manifestPath, paths.sampleManifestFile];
    for (const candidate of candidates) {
      try {
        const raw = await readFile(candidate, "utf8");
        const parsed = updateManifestSchema.parse(JSON.parse(raw));
        if (parsed.channel !== channel) {
          logger.info("Local manifest channel mismatch", {
            expected: channel,
            actual: parsed.channel,
            path: candidate,
          });
          continue;
        }
        logger.info("Loaded local manifest", { path: candidate, version: parsed.version });
        return parsed;
      } catch (error) {
        logger.debug("Unable to load local manifest candidate", {
          path: candidate,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return null;
  }
}
