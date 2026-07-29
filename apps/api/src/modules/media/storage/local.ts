import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from "node:fs";
import { open, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import type { GetObjectResult, PutObjectInput, StorageAdapter } from "./types.js";

function assertSafeKey(key: string): void {
  if (!key || key.includes("\0") || key.startsWith("/") || key.startsWith("\\")) {
    throw new Error("Invalid storage key");
  }
  if (key.split(/[/\\]/).some((part) => part === ".." || part === "")) {
    throw new Error("Invalid storage key");
  }
}

async function walkBytes(root: string): Promise<number> {
  if (!existsSync(root)) return 0;
  let total = 0;
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) total += await walkBytes(full);
    else if (entry.isFile()) total += (await stat(full)).size;
  }
  return total;
}

export function createLocalStorageAdapter(rootDir: string): StorageAdapter {
  const root = resolve(rootDir);
  if (!existsSync(root)) mkdirSync(root, { recursive: true });

  function resolveKey(key: string): string {
    assertSafeKey(key);
    const full = resolve(root, key);
    if (!full.startsWith(root + sep) && full !== root) {
      throw new Error("Path traversal blocked");
    }
    return full;
  }

  return {
    driver: "local",
    encryptionState: "external_unverified",

    async putObject(input: PutObjectInput): Promise<void> {
      const path = resolveKey(input.key);
      mkdirSync(dirname(path), { recursive: true });
      if (Buffer.isBuffer(input.body)) {
        await writeFile(path, input.body);
        return;
      }
      await pipeline(input.body as NodeJS.ReadableStream, createWriteStream(path));
    },

    async getObject(key: string): Promise<GetObjectResult> {
      const path = resolveKey(key);
      const info = statSync(path);
      return {
        body: createReadStream(path),
        contentLength: info.size,
      };
    },

    async getObjectBuffer(key: string): Promise<Buffer> {
      const path = resolveKey(key);
      const handle = await open(path, "r");
      try {
        const info = await handle.stat();
        const buf = Buffer.alloc(info.size);
        await handle.read(buf, 0, info.size, 0);
        return buf;
      } finally {
        await handle.close();
      }
    },

    async deleteObject(key: string): Promise<void> {
      const path = resolveKey(key);
      await rm(path, { force: true });
    },

    async exists(key: string): Promise<boolean> {
      try {
        return existsSync(resolveKey(key));
      } catch {
        return false;
      }
    },

    async getObjectRange(key: string, start: number, end: number): Promise<GetObjectResult> {
      const path = resolveKey(key);
      const info = statSync(path);
      const safeEnd = Math.min(end, info.size - 1);
      const length = safeEnd - start + 1;
      return {
        body: createReadStream(path, { start, end: safeEnd }),
        contentLength: length,
      };
    },

    async healthCheck(): Promise<boolean> {
      try {
        if (!existsSync(root)) mkdirSync(root, { recursive: true });
        return true;
      } catch {
        return false;
      }
    },

    async usedBytes(): Promise<number> {
      return walkBytes(root);
    },
  };
}

export function bufferToReadable(buffer: Buffer): Readable {
  return Readable.from(buffer);
}
