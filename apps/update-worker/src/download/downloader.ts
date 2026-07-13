import { createWriteStream } from "node:fs";
import { mkdir, stat, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { logger } from "../logger.js";

export interface DownloadProgress {
  totalBytes: number | null;
  completedBytes: number;
  percent: number | null;
}

export interface DownloadOptions {
  url: string;
  destination: string;
  maxBytes: number;
  timeoutMs: number;
  retries?: number;
  onProgress?: (progress: DownloadProgress) => void | Promise<void>;
}

export class DownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadError";
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function downloadPackage(options: DownloadOptions): Promise<void> {
  const retries = options.retries ?? 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await downloadOnce(options);
      return;
    } catch (error) {
      lastError = error;
      await unlink(options.destination).catch(() => undefined);
      logger.warn("Download attempt failed", {
        attempt,
        retries,
        url: options.url,
        error: error instanceof Error ? error.message : String(error),
      });
      if (attempt < retries) {
        await sleep(attempt * 1000);
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new DownloadError("Download failed after retries");
}

async function downloadOnce(options: DownloadOptions): Promise<void> {
  await mkdir(dirname(options.destination), { recursive: true });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const response = await fetch(options.url, { signal: controller.signal });
    if (!response.ok || !response.body) {
      throw new DownloadError(`Download failed with status ${response.status}`);
    }

    const contentLength = response.headers.get("content-length");
    const totalBytes = contentLength ? Number(contentLength) : null;
    if (totalBytes !== null && totalBytes > options.maxBytes) {
      throw new DownloadError(`Package exceeds maximum size (${totalBytes} > ${options.maxBytes})`);
    }

    let completedBytes = 0;
    const nodeStream = Readable.fromWeb(response.body as import("stream/web").ReadableStream);

    nodeStream.on("data", (chunk: Buffer) => {
      completedBytes += chunk.length;
      if (completedBytes > options.maxBytes) {
        controller.abort();
        nodeStream.destroy(new DownloadError("Package exceeds maximum size during download"));
        return;
      }
      const percent =
        totalBytes && totalBytes > 0
          ? Math.min(100, Math.round((completedBytes / totalBytes) * 100))
          : null;
      void options.onProgress?.({
        totalBytes,
        completedBytes,
        percent,
      });
    });

    await pipeline(nodeStream, createWriteStream(options.destination));
    const fileStat = await stat(options.destination);
    if (fileStat.size > options.maxBytes) {
      throw new DownloadError("Downloaded file exceeds maximum allowed size");
    }
    logger.info("Download completed", {
      destination: options.destination,
      bytes: fileStat.size,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function cleanupDownload(path: string): Promise<void> {
  await unlink(path).catch(() => undefined);
}
