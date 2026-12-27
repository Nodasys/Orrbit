import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { nativeHelperPath } from "./native-helper.js";

/**
 * Delta updates: download only the chunks of the app that changed (see native/orrbit-helper
 * src/delta.rs). The signed manifest pins the index by hash; the helper checks every chunk
 * and every rebuilt file against it. Any failure falls back to the full installer.
 */
export interface DeltaInfo {
  format: 1;
  indexUrl: string;
  indexSha256: string;
  indexSizeBytes: number;
  chunkBaseUrl: string;
}

export function parseDeltaInfo(value: unknown): DeltaInfo | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<DeltaInfo>;
  if (
    item.format !== 1 ||
    typeof item.indexUrl !== "string" ||
    typeof item.chunkBaseUrl !== "string" ||
    !/^[a-f0-9]{64}$/.test(item.indexSha256 ?? "") ||
    !Number.isSafeInteger(item.indexSizeBytes) ||
    (item.indexSizeBytes ?? 0) <= 0 ||
    (item.indexSizeBytes ?? 0) > 20_000_000
  ) {
    return null;
  }
  return {
    format: 1,
    indexUrl: item.indexUrl,
    indexSha256: item.indexSha256 as string,
    indexSizeBytes: item.indexSizeBytes as number,
    chunkBaseUrl: item.chunkBaseUrl.endsWith("/") ? item.chunkBaseUrl : `${item.chunkBaseUrl}/`,
  };
}

/** Folder Orrbit runs from; a delta can only replace files there if it is writable. */
export function installDirectory(exePath: string): string {
  return dirname(exePath);
}

export function deltaAvailable(installDir: string): boolean {
  if (process.platform !== "win32" || !nativeHelperPath()) return false;
  // Per-machine installs (Program Files) need the installer, which can ask for rights.
  const probe = join(installDir, `.orrbit-write-test-${randomUUID()}`);
  try {
    writeFileSync(probe, "");
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/** Runs one helper command and returns its JSON answer. */
export function runHelper(args: string[], signal?: AbortSignal): Promise<Record<string, unknown>> {
  const helper = nativeHelperPath();
  if (!helper) return Promise.reject(new Error("The native helper is missing"));
  return new Promise((resolve, reject) => {
    const child = spawn(helper, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.setEncoding("utf8").on("data", (data: string) => {
      output += data;
      if (output.length > 50_000_000) child.kill();
    });
    child.stderr.setEncoding("utf8").on("data", (data: string) => {
      errors = (errors + data).slice(-2000);
    });
    child.once("error", reject);
    child.once("close", () => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(new Error("Cancelled"));
      const line = output.trim().split("\n").pop() ?? "";
      try {
        const result = JSON.parse(line) as Record<string, unknown>;
        if (result.ok === true) return resolve(result);
        reject(new Error(String(result.error ?? "The native helper failed")));
      } catch {
        reject(new Error(errors.trim() || "The native helper gave no answer"));
      }
    });
  });
}

const CHUNK_CONCURRENCY = 6;
const CHUNK_RETRIES = 3;

async function fetchToFile(url: string, target: string, signal: AbortSignal): Promise<number> {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  });
  if (!response.ok || !response.body) throw new Error(`Chunk HTTP ${response.status}`);
  const temporary = `${target}.part`;
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(temporary), {
    signal,
  });
  renameSync(temporary, target);
  return statSync(target).size;
}

export interface DeltaDownloadResult {
  stagingDir: string;
  downloadBytes: number;
  changedFiles: number;
}

/**
 * Downloads what this installation lacks and rebuilds the new version in `workDir/staging`.
 * `trusted` must accept every URL fetched (same origin as the feed).
 */
export async function prepareDelta(input: {
  delta: DeltaInfo;
  installDir: string;
  workDir: string;
  signal: AbortSignal;
  trusted: (url: string) => boolean;
  onProgress: (received: number, total: number) => void;
}): Promise<DeltaDownloadResult> {
  const { delta, installDir, workDir, signal } = input;
  if (!input.trusted(delta.indexUrl) || !input.trusted(delta.chunkBaseUrl)) {
    throw new Error("Untrusted delta location");
  }
  mkdirSync(join(workDir, "chunks"), { recursive: true });

  const response = await fetch(delta.indexUrl, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  });
  if (!response.ok) throw new Error(`Delta index HTTP ${response.status}`);
  const indexBytes = Buffer.from(await response.arrayBuffer());
  if (
    indexBytes.length !== delta.indexSizeBytes ||
    createHash("sha256").update(indexBytes).digest("hex") !== delta.indexSha256
  ) {
    throw new Error("Delta index does not match the signed manifest");
  }
  const indexPath = join(workDir, "index.json");
  writeFileSync(indexPath, indexBytes);

  const plan = await runHelper(
    ["delta", "plan", "--index", indexPath, "--install", installDir],
    signal,
  );
  const missing = Array.isArray(plan.missing)
    ? (plan.missing as Array<{ h: string; z: number }>)
    : [];
  const total = Number(plan.downloadBytes) || 0;
  let received = 0;
  input.onProgress(0, total);

  const queue = missing.filter((item) => /^[a-f0-9]{64}$/.test(item.h));
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const target = join(workDir, "chunks", `${item.h}.zst`);
      if (existsSync(target) && statSync(target).size === item.z) {
        received += item.z;
        input.onProgress(received, total);
        continue;
      }
      const url = new URL(`${item.h.slice(0, 2)}/${item.h}.zst`, delta.chunkBaseUrl).toString();
      for (let attempt = 0; ; attempt += 1) {
        try {
          // Read after the await: "received += await" would add to a stale total.
          const size = await fetchToFile(url, target, signal);
          received += size;
          input.onProgress(received, total);
          break;
        } catch (error) {
          if (signal.aborted || attempt + 1 >= CHUNK_RETRIES) throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: CHUNK_CONCURRENCY }, worker));

  const stagingDir = join(workDir, "staging");
  await runHelper(
    [
      "delta",
      "build",
      "--index",
      indexPath,
      "--install",
      installDir,
      "--chunks",
      join(workDir, "chunks"),
      "--staging",
      stagingDir,
    ],
    signal,
  );
  // The chunks are inside the rebuilt files now.
  rmSync(join(workDir, "chunks"), { recursive: true, force: true });
  return { stagingDir, downloadBytes: total, changedFiles: Number(plan.changedFiles) || 0 };
}

export function deltaReady(stagingDir: string): boolean {
  return existsSync(join(stagingDir, ".orrbit-delta.json"));
}

/**
 * Starts the swap. The helper waits for this process to exit, replaces the files (keeping the
 * old ones in `backupDir`), then reopens Orrbit when asked. It runs from a copy, because the
 * helper in resources/bin may itself be replaced.
 */
export function startDeltaApply(input: {
  stagingDir: string;
  installDir: string;
  backupDir: string;
  version: string | null;
  relaunchExe: string | null;
  resultFile: string;
  workDir: string;
}): Promise<void> {
  const helper = nativeHelperPath();
  if (!helper) return Promise.reject(new Error("The native helper is missing"));
  mkdirSync(input.workDir, { recursive: true });
  const runner = join(input.workDir, "orrbit-helper-apply.exe");
  copyFileSync(helper, runner);
  rmSync(input.resultFile, { force: true });
  const args = [
    "delta",
    "apply",
    "--staging",
    input.stagingDir,
    "--install",
    input.installDir,
    "--backup",
    input.backupDir,
    "--wait-pid",
    String(process.pid),
    "--result",
    input.resultFile,
  ];
  if (input.version) args.push("--version", input.version);
  if (input.relaunchExe) args.push("--relaunch", input.relaunchExe);
  return new Promise((resolve, reject) => {
    const child = spawn(runner, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

export function removeTree(path: string | null | undefined): void {
  if (!path) return;
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    // Locked for a moment: the next startup cleans it.
  }
}
