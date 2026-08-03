import { createHash, randomBytes } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../../config/env.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));
const storageRoot = join(resolve(apiRoot, "../../../", env.STORAGE_LOCAL_DIR), "gifs");

export interface StoredMediaFile {
  storagePath: string;
  sizeBytes: number;
  checksum: string;
}

export interface MediaStorage {
  save(workspaceId: string, data: Buffer, ext: string): StoredMediaFile;
  read(workspaceId: string, storagePath: string): Buffer;
  createReadStream(workspaceId: string, storagePath: string): ReturnType<typeof createReadStream>;
  remove(workspaceId: string, storagePath: string): void;
  workspaceDir(workspaceId: string): string;
}

function ensureWorkspaceDir(workspaceId: string): string {
  const dir = join(storageRoot, workspaceId);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export class LocalMediaStorage implements MediaStorage {
  workspaceDir(workspaceId: string): string {
    return ensureWorkspaceDir(workspaceId);
  }

  save(workspaceId: string, data: Buffer, ext: string): StoredMediaFile {
    const checksum = createHash("sha256").update(data).digest("hex");
    const filename = `${randomBytes(16).toString("hex")}.${ext}`;
    const dir = ensureWorkspaceDir(workspaceId);
    writeFileSync(join(dir, filename), data);
    return { storagePath: filename, sizeBytes: data.length, checksum };
  }

  read(workspaceId: string, storagePath: string): Buffer {
    const path = join(ensureWorkspaceDir(workspaceId), storagePath);
    if (!existsSync(path)) throw new Error("Media file not found");
    return readFileSync(path);
  }

  createReadStream(workspaceId: string, storagePath: string) {
    const path = join(ensureWorkspaceDir(workspaceId), storagePath);
    if (!existsSync(path)) throw new Error("Media file not found");
    return createReadStream(path);
  }

  remove(workspaceId: string, storagePath: string): void {
    const path = join(ensureWorkspaceDir(workspaceId), storagePath);
    if (existsSync(path)) unlinkSync(path);
  }
}

export interface S3MediaStorage extends MediaStorage {
  readonly kind: "s3";
}

export interface MinioMediaStorage extends MediaStorage {
  readonly kind: "minio";
}

export const localGifStorage = new LocalMediaStorage();

export function validateGifSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "image/gif") {
    return buffer.length >= 6 && buffer.subarray(0, 3).toString() === "GIF";
  }
  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString() === "RIFF" &&
      buffer.subarray(8, 12).toString() === "WEBP"
    );
  }
  return false;
}

export function isAllowedGifUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname === "media.giphy.com" || parsed.hostname.endsWith(".giphy.com"))
      return true;
    return parsed.hostname.endsWith(
      env.PUBLIC_BASE_URL.replace(/^https?:\/\//, "").split(":")[0] ?? "",
    );
  } catch {
    return false;
  }
}
