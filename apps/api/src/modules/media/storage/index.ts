import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { env } from "../../../config/env.js";
import { createLocalStorageAdapter } from "./local.js";
import { createS3StorageAdapter } from "./s3.js";
import type { StorageAdapter } from "./types.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));

let cached: StorageAdapter | null = null;

export function getMediaStorageRoot(): string {
  return resolve(apiRoot, "../../../../", env.ATTACHMENTS_LOCAL_PATH);
}

export function getMediaTempRoot(): string {
  return resolve(apiRoot, "../../../../", env.ATTACHMENTS_TEMP_PATH);
}

export function getStorageAdapter(): StorageAdapter {
  if (cached) return cached;
  const driver = env.ATTACHMENTS_STORAGE_DRIVER ?? env.STORAGE_DRIVER;
  if (driver === "s3") {
    if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new Error("S3 storage selected but S3_BUCKET / credentials are missing");
    }
    cached = createS3StorageAdapter({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      serverSideEncryption: env.S3_SERVER_SIDE_ENCRYPTION === "AES256" ? "AES256" : undefined,
    });
  } else {
    cached = createLocalStorageAdapter(getMediaStorageRoot());
  }
  return cached;
}

export function mediaCategoryPrefix(
  category:
    | "images"
    | "videos"
    | "audio"
    | "documents"
    | "thumbnails"
    | "previews"
    | "temp"
    | "originals"
    | "quarantine",
): string {
  return `attachments/${category}`;
}

export type { StorageAdapter } from "./types.js";
