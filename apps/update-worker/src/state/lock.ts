import { open, readFile, unlink, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { paths } from "../paths.js";
import { logger } from "../logger.js";

const STALE_LOCK_MS = 30 * 60 * 1000;

interface LockPayload {
  pid: number;
  acquiredAt: string;
  owner: string;
}

export class UpdateLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpdateLockError";
  }
}

export class UpdateLock {
  private held = false;
  private owner = "update-worker";

  async acquire(owner = "update-worker"): Promise<void> {
    this.owner = owner;
    await mkdir(dirname(paths.lockFile), { recursive: true });

    const existing = await this.readLock();
    if (existing && !this.isStale(existing)) {
      throw new UpdateLockError(
        `Update lock held by pid ${existing.pid} since ${existing.acquiredAt}`,
      );
    }
    if (existing && this.isStale(existing)) {
      logger.warn("Removing stale update lock", { lock: existing });
      await this.releaseForce();
    }

    try {
      const handle = await open(paths.lockFile, "wx");
      const payload: LockPayload = {
        pid: process.pid,
        acquiredAt: new Date().toISOString(),
        owner,
      };
      await handle.writeFile(JSON.stringify(payload, null, 2));
      await handle.close();
      this.held = true;
      logger.info("Acquired update lock", { owner });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "EEXIST") {
        throw new UpdateLockError("Another update operation holds the lock");
      }
      throw error;
    }
  }

  async release(): Promise<void> {
    if (!this.held) return;
    const current = await this.readLock();
    if (current?.pid === process.pid) {
      await unlink(paths.lockFile).catch(() => undefined);
      logger.info("Released update lock");
    }
    this.held = false;
  }

  async releaseForce(): Promise<void> {
    await unlink(paths.lockFile).catch(() => undefined);
    this.held = false;
  }

  async isLocked(): Promise<boolean> {
    const current = await this.readLock();
    if (!current) return false;
    if (this.isStale(current)) {
      await this.releaseForce();
      return false;
    }
    return true;
  }

  private isStale(lock: LockPayload): boolean {
    const age = Date.now() - new Date(lock.acquiredAt).getTime();
    return age > STALE_LOCK_MS;
  }

  private async readLock(): Promise<LockPayload | null> {
    try {
      const raw = await readFile(paths.lockFile, "utf8");
      return JSON.parse(raw) as LockPayload;
    } catch {
      return null;
    }
  }
}

export const updateLock = new UpdateLock();

export async function writeLockMarker(owner: string): Promise<void> {
  await mkdir(dirname(paths.lockFile), { recursive: true });
  const payload: LockPayload = {
    pid: process.pid,
    acquiredAt: new Date().toISOString(),
    owner,
  };
  await writeFile(paths.lockFile, JSON.stringify(payload, null, 2), "utf8");
}
