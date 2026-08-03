import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  access,
  chmod,
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as tar from "tar";
import { env } from "../../config/env.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getInstalledVersion } from "../../lib/version.js";

const moduleRoot = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(moduleRoot, "../../..");
const backupRoot = resolve(apiRoot, env.BACKUP_ROOT);
const storageRoot = resolve(apiRoot, env.STORAGE_LOCAL_DIR);
const lockPath = join(backupRoot, ".operations.lock");

export type BackupKind = "manual" | "scheduled" | "pre_update" | "safety";

export interface BackupManifest {
  backupId: string;
  createdAt: string;
  backendVersion: string;
  databaseSchemaVersion: string;
  storageSchemaVersion: 1;
  kind: BackupKind;
  protected: boolean;
  state: "complete";
  components: Array<{ name: string; file: string; sizeBytes: number; sha256: string }>;
  encryption: { cipher: "aes-256-cbc"; kdf: "pbkdf2"; iterations: 200000 };
  validation: { result: "passed"; verifiedAt: string };
  compatibleRestore: { postgresMajor: 16; minimumBackendVersion: string };
  archiveSizeBytes: number;
  archiveSha256: string;
  remoteCopiedAt: string | null;
  lastRestoreTest?: {
    at: string;
    result: "passed" | "failed";
    durationMs: number;
    reason?: string;
  };
}

let activeOperation: string | null = null;

function databaseUrl(databaseName?: string): string {
  const url = new URL(env.DATABASE_URL);
  url.searchParams.delete("schema");
  if (databaseName) url.pathname = `/${databaseName}`;
  return url.toString();
}

function validateDatabaseName(value: string): string {
  if (!/^[A-Za-z0-9_]{1,63}$/.test(value)) {
    throw new Error("DATABASE_URL contains an unsafe database name");
  }
  return value;
}

function derivedDatabaseName(base: string, suffix: string): string {
  return `${base.slice(0, Math.max(1, 62 - suffix.length))}_${suffix}`;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function storageEntries(path: string): Promise<string[]> {
  return (await readdir(path)).filter((name) => !/^\.(?:restore|recovery|failed)-/.test(name));
}

async function run(
  command: string,
  args: string[],
  options: { stdoutFile?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...options.env },
      stdio: ["ignore", options.stdoutFile ? "pipe" : "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const output = options.stdoutFile ? createWriteStream(options.stdoutFile) : null;
    if (output) child.stdout.pipe(output);
    else child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", reject);
    child.on("close", (code) => {
      output?.end();
      if (code === 0) resolvePromise(stdout.trim());
      else reject(new Error(`${command} failed: ${stderr.trim().slice(0, 500)}`));
    });
  });
}

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolvePromise);
  });
  return hash.digest("hex");
}

async function passphraseFile(): Promise<string> {
  if (!env.BACKUP_ENABLED) throw new Error("Backups are disabled");
  if (!env.BACKUP_PASSPHRASE_FILE) throw new Error("BACKUP_PASSPHRASE_FILE is required");
  const path = resolve(env.BACKUP_PASSPHRASE_FILE);
  const info = await stat(path);
  if (!info.isFile() || info.size < 24) {
    throw new Error("Backup passphrase file must contain at least 24 bytes");
  }
  if (process.platform !== "win32" && (info.mode & 0o077) !== 0) {
    throw new Error("Backup passphrase file permissions must be 0600 or stricter");
  }
  return path;
}

async function schemaVersion(): Promise<string> {
  const output = await run("psql", [
    databaseUrl(),
    "-At",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    'SELECT COALESCE(MAX("finished_at")::text, \'none\') FROM "_prisma_migrations" WHERE "rolled_back_at" IS NULL',
  ]);
  return output || "none";
}

async function component(
  name: string,
  file: string,
): Promise<BackupManifest["components"][number]> {
  const info = await stat(file);
  return { name, file: name, sizeBytes: info.size, sha256: await sha256(file) };
}

export function operationLockIsStale(startedAt: string, now = Date.now()): boolean {
  const started = Date.parse(startedAt);
  return Number.isFinite(started) && now - started > 24 * 60 * 60 * 1_000;
}

async function acquire(operation: string): Promise<() => Promise<void>> {
  if (activeOperation) throw new Error(`Operations busy: ${activeOperation}`);
  await mkdir(backupRoot, { recursive: true, mode: 0o700 });
  let handle = await open(lockPath, "wx", 0o600).catch(() => null);
  if (!handle) {
    const current = await readFile(lockPath, "utf8")
      .then((value) => JSON.parse(value) as { startedAt?: string })
      .catch(() => null);
    // ponytail: 24h exceeds the supported RTO; replace with host-native flock if restores outgrow it.
    if (current?.startedAt && operationLockIsStale(current.startedAt)) {
      const stalePath = `${lockPath}.stale-${Date.now()}`;
      await rename(lockPath, stalePath).catch(() => undefined);
      handle = await open(lockPath, "wx", 0o600).catch(() => null);
      await rm(stalePath, { force: true });
    }
  }
  if (!handle) throw new Error("Another backup or restore operation is running");
  activeOperation = operation;
  await handle.writeFile(
    JSON.stringify({ operation, pid: process.pid, startedAt: new Date().toISOString() }),
  );
  await handle.close();
  return async () => {
    activeOperation = null;
    await rm(lockPath, { force: true });
  };
}

export async function createBackup(
  kind: BackupKind = "manual",
  protect = kind !== "scheduled",
): Promise<BackupManifest> {
  const release = await acquire(`create:${kind}`);
  const backupId = `${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(4).toString("hex")}`;
  const staging = join(backupRoot, `.${backupId}.incomplete`);
  const plainArchive = join(backupRoot, `.${backupId}.tar`);
  const encryptedTemp = join(backupRoot, `.${backupId}.orrbit.tmp`);
  const encryptedPath = join(backupRoot, `${backupId}.orrbit`);
  try {
    const secretFile = await passphraseFile();
    await mkdir(staging, { recursive: true, mode: 0o700 });
    if (
      (env.STORAGE_DRIVER === "s3" || env.ATTACHMENTS_STORAGE_DRIVER === "s3") &&
      !env.BACKUP_STORAGE_SOURCE
    ) {
      throw new Error("BACKUP_STORAGE_SOURCE is required for object-backed media");
    }
    const remoteStorageSize = env.BACKUP_STORAGE_SOURCE
      ? (JSON.parse(await run("rclone", ["size", "--json", env.BACKUP_STORAGE_SOURCE])) as {
          bytes?: number;
        })
      : null;
    const [databaseBytesRaw, storageBytesRaw, free] = await Promise.all([
      run("psql", [
        databaseUrl(),
        "-At",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "SELECT pg_database_size(current_database())",
      ]),
      env.BACKUP_STORAGE_SOURCE
        ? String(remoteStorageSize?.bytes ?? 0)
        : exists(storageRoot).then((present) => (present ? run("du", ["-sb", storageRoot]) : "0")),
      statfs(backupRoot),
    ]);
    const databaseBytes = Number(databaseBytesRaw);
    const storageBytes = Number(storageBytesRaw.split(/\s+/)[0] ?? 0);
    const requiredBytes = Math.ceil(
      (databaseBytes + storageBytes) * (env.BACKUP_STORAGE_SOURCE ? 5 : 4) + 64 * 1024 * 1024,
    );
    if (!hasSufficientDiskSpace(free.bavail * free.bsize, requiredBytes)) {
      throw new Error(`Insufficient disk space for backup: need ${requiredBytes} bytes`);
    }

    const databaseDump = join(staging, "database.dump");
    await run("pg_dump", [
      "--format=custom",
      "--compress=6",
      "--no-owner",
      "--no-acl",
      "--file",
      databaseDump,
      databaseUrl(),
    ]);

    const storageArchive = join(staging, "storage.tar");
    const storageCaptureRoot = env.BACKUP_STORAGE_SOURCE
      ? join(staging, "remote-storage")
      : storageRoot;
    if (env.BACKUP_STORAGE_SOURCE) {
      await mkdir(storageCaptureRoot, { recursive: true, mode: 0o700 });
      await run("rclone", ["copy", env.BACKUP_STORAGE_SOURCE, storageCaptureRoot]);
    } else if (!(await exists(storageCaptureRoot))) {
      await mkdir(storageCaptureRoot, { recursive: true, mode: 0o700 });
    }
    const capturedStorageEntries = await storageEntries(storageCaptureRoot);
    await tar.create(
      { file: storageArchive, cwd: storageCaptureRoot, portable: true },
      capturedStorageEntries,
    );

    const configDir = join(staging, "config");
    await mkdir(configDir);
    const configuredPaths = env.BACKUP_CONFIG_PATHS.split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const candidates = [
      resolve(apiRoot, "../../VERSION"),
      resolve(apiRoot, "prisma/schema.prisma"),
      ...configuredPaths.map((value) => resolve(value)),
    ];
    const configIndex: Array<{ source: string; file: string }> = [];
    for (const [index, source] of candidates.entries()) {
      if (!(await exists(source))) continue;
      const file = `${index}-${source.split(/[\\/]/).pop()}`;
      const target = join(configDir, file);
      await copyFile(source, target);
      configIndex.push({ source, file });
    }
    await writeFile(join(configDir, "index.json"), JSON.stringify(configIndex, null, 2));
    const configArchive = join(staging, "config.tar");
    await tar.create(
      { file: configArchive, cwd: configDir, portable: true },
      await readdir(configDir),
    );

    const components = await Promise.all([
      component("database.dump", databaseDump),
      component("storage.tar", storageArchive),
      component("config.tar", configArchive),
    ]);
    const createdAt = new Date().toISOString();
    const innerManifest = {
      backupId,
      createdAt,
      backendVersion: getInstalledVersion(),
      databaseSchemaVersion: await schemaVersion(),
      storageSchemaVersion: 1,
      kind,
      protected: protect,
      state: "complete",
      components,
      encryption: { cipher: "aes-256-cbc", kdf: "pbkdf2", iterations: 200000 },
      validation: { result: "passed", verifiedAt: createdAt },
      compatibleRestore: {
        postgresMajor: 16,
        minimumBackendVersion: getInstalledVersion(),
      },
    } satisfies Omit<
      BackupManifest,
      "archiveSizeBytes" | "archiveSha256" | "remoteCopiedAt" | "lastRestoreTest"
    >;
    await writeFile(join(staging, "manifest.json"), JSON.stringify(innerManifest, null, 2), {
      mode: 0o600,
    });
    await tar.create({ file: plainArchive, cwd: staging, portable: true }, [
      "database.dump",
      "storage.tar",
      "config.tar",
      "manifest.json",
    ]);
    await run("openssl", [
      "enc",
      "-aes-256-cbc",
      "-pbkdf2",
      "-iter",
      "200000",
      "-salt",
      "-in",
      plainArchive,
      "-out",
      encryptedTemp,
      "-pass",
      `file:${secretFile}`,
    ]);
    await chmod(encryptedTemp, 0o600);
    await rename(encryptedTemp, encryptedPath);

    const info = await stat(encryptedPath);
    let manifest: BackupManifest = {
      ...innerManifest,
      archiveSizeBytes: info.size,
      archiveSha256: await sha256(encryptedPath),
      remoteCopiedAt: null,
    };
    const sidecarPath = join(backupRoot, `${backupId}.manifest.json`);
    await writeFile(sidecarPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    await verifyBackup(backupId, false);
    if (env.BACKUP_REMOTE_DEST) {
      const remoteRoot = env.BACKUP_REMOTE_DEST.replace(/\/$/, "");
      try {
        await run("rclone", ["copyto", encryptedPath, `${remoteRoot}/${backupId}.orrbit`]);
        manifest = { ...manifest, remoteCopiedAt: new Date().toISOString() };
        await writeFile(sidecarPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
        await run("rclone", ["copyto", sidecarPath, `${remoteRoot}/${backupId}.manifest.json`]);
      } catch {
        // Local backup remains valid; the operator alert reports missing separation.
      }
    }
    const deleted = await applyRetention();
    if (deleted.length > 0) {
      await recordSecurityAudit({
        action: "operator.backup_retention_deleted",
        metadata: { backupIds: deleted },
      }).catch(() => undefined);
    }
    await recordSecurityAudit({
      action: "operator.backup_created",
      metadata: { target: backupId, result: "success", kind, origin: "backup-service" },
    }).catch(() => undefined);
    return manifest;
  } catch (error) {
    await writeFile(
      join(backupRoot, `${backupId}.failed.json`),
      JSON.stringify({
        backupId,
        state: "failed",
        createdAt: new Date().toISOString(),
        reason: error instanceof Error ? error.message.slice(0, 500) : "Backup failed",
      }),
      { mode: 0o600 },
    ).catch(() => undefined);
    await recordSecurityAudit({
      action: "operator.backup_created",
      metadata: {
        target: backupId,
        result: "failure",
        kind,
        origin: "backup-service",
        reason: error instanceof Error ? error.message.slice(0, 300) : "Backup failed",
      },
    }).catch(() => undefined);
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
    await rm(plainArchive, { force: true });
    await rm(encryptedTemp, { force: true });
    await release();
  }
}

async function extractVerified(
  backupId: string,
): Promise<{ directory: string; manifest: BackupManifest }> {
  const manifestPath = join(backupRoot, `${backupId}.manifest.json`);
  const encryptedPath = join(backupRoot, `${backupId}.orrbit`);
  const parsed: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!isValidBackupManifest(parsed) || parsed.backupId !== backupId) {
    throw new Error("Backup manifest is incomplete or invalid");
  }
  const manifest = parsed;
  if ((await sha256(encryptedPath)) !== manifest.archiveSha256) {
    throw new Error("Encrypted archive checksum mismatch");
  }
  const free = await statfs(backupRoot);
  if (free.bavail * free.bsize < manifest.archiveSizeBytes * 3) {
    throw new Error("Insufficient disk space to verify backup");
  }
  const directory = join(backupRoot, `.${backupId}.verify-${randomBytes(3).toString("hex")}`);
  const plain = `${directory}.tar`;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await run("openssl", [
      "enc",
      "-d",
      "-aes-256-cbc",
      "-pbkdf2",
      "-iter",
      "200000",
      "-in",
      encryptedPath,
      "-out",
      plain,
      "-pass",
      `file:${await passphraseFile()}`,
    ]);
    await tar.extract({ file: plain, cwd: directory, strict: true });
    for (const expected of manifest.components) {
      const path = join(directory, expected.file);
      const info = await stat(path);
      if (info.size !== expected.sizeBytes || (await sha256(path)) !== expected.sha256) {
        throw new Error(`Component verification failed: ${expected.name}`);
      }
    }
    await run("pg_restore", ["--list", join(directory, "database.dump")]);
    return { directory, manifest };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(plain, { force: true });
  }
}

export async function verifyBackup(backupId: string, locked = true): Promise<BackupManifest> {
  const release = locked ? await acquire(`verify:${backupId}`) : async () => undefined;
  let extracted: string | null = null;
  try {
    const result = await extractVerified(backupId);
    extracted = result.directory;
    return result.manifest;
  } finally {
    if (extracted) await rm(extracted, { recursive: true, force: true });
    await release();
  }
}

export function hasSufficientDiskSpace(freeBytes: number, requiredBytes: number): boolean {
  return Number.isFinite(freeBytes) && Number.isFinite(requiredBytes) && freeBytes >= requiredBytes;
}

export async function restoreTest(backupId: string): Promise<BackupManifest> {
  const release = await acquire(`restore-test:${backupId}`);
  const started = Date.now();
  let directory: string | null = null;
  const verificationDatabase = `orrbit_verify_${randomBytes(6).toString("hex")}`;
  try {
    const result = await extractVerified(backupId);
    directory = result.directory;
    await run("psql", [
      databaseUrl("postgres"),
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `CREATE DATABASE "${verificationDatabase}"`,
    ]);
    await run("pg_restore", [
      "--exit-on-error",
      "--no-owner",
      "--no-acl",
      "--dbname",
      databaseUrl(verificationDatabase),
      join(directory, "database.dump"),
    ]);
    const integrity = await run("psql", [
      databaseUrl(verificationDatabase),
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      'SELECT (SELECT COUNT(*) FROM "User") > 0 AND (SELECT COUNT(*) FROM "_prisma_migrations" WHERE "rolled_back_at" IS NULL) > 0 AND COALESCE((SELECT BOOL_AND(convalidated) FROM pg_constraint WHERE contype = \'f\'), true)',
    ]);
    if (integrity !== "t") throw new Error("Restored database integrity checks failed");
    await tar.list({ file: join(directory, "storage.tar") });
    const manifest = {
      ...result.manifest,
      lastRestoreTest: {
        at: new Date().toISOString(),
        result: "passed" as const,
        durationMs: Date.now() - started,
      },
    };
    await writeFile(
      join(backupRoot, `${backupId}.manifest.json`),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    return manifest;
  } catch (error) {
    const manifestPath = join(backupRoot, `${backupId}.manifest.json`);
    if (await exists(manifestPath)) {
      const current = JSON.parse(await readFile(manifestPath, "utf8")) as BackupManifest;
      await writeFile(
        manifestPath,
        JSON.stringify(
          {
            ...current,
            lastRestoreTest: {
              at: new Date().toISOString(),
              result: "failed",
              durationMs: Date.now() - started,
              reason: error instanceof Error ? error.message.slice(0, 500) : "Restore test failed",
            },
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
    }
    throw error;
  } finally {
    await run("psql", [
      databaseUrl("postgres"),
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `DROP DATABASE IF EXISTS "${verificationDatabase}" WITH (FORCE)`,
    ]).catch(() => undefined);
    if (directory) await rm(directory, { recursive: true, force: true });
    await release();
  }
}

export async function restoreBackup(
  backupId: string,
  options: { writesStopped: boolean; restoreStorage?: boolean; restoreConfig?: boolean },
): Promise<{ recoveryDatabase: string; recoveryStorage: string | null }> {
  if (!options.writesStopped) {
    throw new Error("Restore requires all application writers to be stopped");
  }
  const release = await acquire(`restore:${backupId}`);
  let directory: string | null = null;
  const currentDatabase = validateDatabaseName(new URL(databaseUrl()).pathname.slice(1));
  const restoredDatabase = derivedDatabaseName(
    currentDatabase,
    `restore_${randomBytes(5).toString("hex")}`,
  );
  const recoveryDatabase = derivedDatabaseName(currentDatabase, `recovery_${Date.now()}`);
  const failedDatabase = derivedDatabaseName(currentDatabase, `failed_${Date.now()}`);
  let recoveryStorage: string | null = null;
  let restoredStorage: string | null = null;
  let databaseSwapped = false;
  let storageOriginalMoved = false;
  let storageSwapped = false;
  let restoredStorageEntries: string[] = [];
  const configRollbacks: Array<{ target: string; previous: string | null }> = [];
  try {
    await recordSecurityAudit({
      action: "operator.restore_attempt",
      metadata: { target: backupId, result: "started", origin: "system-cli" },
    });
    const result = await extractVerified(backupId);
    directory = result.directory;
    await run("psql", [
      databaseUrl("postgres"),
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `CREATE DATABASE "${restoredDatabase}"`,
    ]);
    await run("pg_restore", [
      "--exit-on-error",
      "--no-owner",
      "--no-acl",
      "--dbname",
      databaseUrl(restoredDatabase),
      join(directory, "database.dump"),
    ]);
    const integrity = await run("psql", [
      databaseUrl(restoredDatabase),
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      'SELECT (SELECT COUNT(*) FROM "User") > 0 AND (SELECT COUNT(*) FROM "_prisma_migrations" WHERE "rolled_back_at" IS NULL) > 0 AND COALESCE((SELECT BOOL_AND(convalidated) FROM pg_constraint WHERE contype = \'f\'), true)',
    ]);
    if (integrity !== "t") throw new Error("Restored database integrity checks failed");

    if (options.restoreStorage !== false) {
      await mkdir(storageRoot, { recursive: true, mode: 0o700 });
      const storageFree = await statfs(storageRoot);
      const storageComponent = result.manifest.components.find(
        (item) => item.name === "storage.tar",
      );
      if (
        !storageComponent ||
        !hasSufficientDiskSpace(
          storageFree.bavail * storageFree.bsize,
          storageComponent.sizeBytes * 2,
        )
      ) {
        throw new Error("Insufficient disk space to restore media storage");
      }
      restoredStorage = join(storageRoot, `.restore-${Date.now()}`);
      recoveryStorage = join(storageRoot, `.recovery-${Date.now()}`);
      await mkdir(restoredStorage, { recursive: true, mode: 0o700 });
      await tar.extract({
        file: join(directory, "storage.tar"),
        cwd: restoredStorage,
        strict: true,
      });
      restoredStorageEntries = await storageEntries(restoredStorage);
    }

    await run("psql", [
      databaseUrl("postgres"),
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('${currentDatabase}', '${restoredDatabase}') AND pid <> pg_backend_pid(); BEGIN; ALTER DATABASE "${currentDatabase}" RENAME TO "${recoveryDatabase}"; ALTER DATABASE "${restoredDatabase}" RENAME TO "${currentDatabase}"; COMMIT;`,
    ]);
    databaseSwapped = true;

    if (restoredStorage && recoveryStorage) {
      await mkdir(recoveryStorage, { recursive: true, mode: 0o700 });
      for (const name of await storageEntries(storageRoot)) {
        await rename(join(storageRoot, name), join(recoveryStorage, name));
        storageOriginalMoved = true;
      }
      for (const name of restoredStorageEntries) {
        await rename(join(restoredStorage, name), join(storageRoot, name));
      }
      storageSwapped = true;
    }

    if (options.restoreConfig) {
      const restoredConfig = join(directory, "config");
      await mkdir(restoredConfig);
      await tar.extract({ file: join(directory, "config.tar"), cwd: restoredConfig, strict: true });
      const index = JSON.parse(
        await readFile(join(restoredConfig, "index.json"), "utf8"),
      ) as Array<{
        source: string;
        file: string;
      }>;
      const rollbackDir = join(directory, "config-rollback");
      await mkdir(rollbackDir);
      for (const item of index) {
        if (!/^\d+-[^/\\]+$/.test(item.file)) {
          throw new Error("Backup contains an unsafe config filename");
        }
        const source = resolve(item.source);
        const allowed = [
          resolve(apiRoot, "../../VERSION"),
          resolve(apiRoot, "prisma/schema.prisma"),
          ...env.BACKUP_CONFIG_PATHS.split(",")
            .map((value) => value.trim())
            .filter(Boolean)
            .map((value) => resolve(value)),
        ];
        if (!allowed.includes(source))
          throw new Error("Backup contains an unapproved config target");
        const previous = (await exists(source)) ? join(rollbackDir, item.file) : null;
        if (previous) await copyFile(source, previous);
        await copyFile(join(restoredConfig, item.file), source);
        configRollbacks.push({ target: source, previous });
      }
    }

    await recordSecurityAudit({
      action: "operator.restore_completed",
      metadata: { target: backupId, result: "success", origin: "system-cli" },
    });
    return { recoveryDatabase, recoveryStorage };
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const item of configRollbacks.reverse()) {
      try {
        if (item.previous) await copyFile(item.previous, item.target);
        else await rm(item.target, { force: true });
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError.message : "config rollback failed",
        );
      }
    }
    if ((storageOriginalMoved || storageSwapped) && recoveryStorage) {
      try {
        let failedStorage: string | null = null;
        if (storageSwapped) {
          failedStorage = join(storageRoot, `.failed-${Date.now()}`);
          await mkdir(failedStorage, { recursive: true, mode: 0o700 });
          for (const name of restoredStorageEntries) {
            const current = join(storageRoot, name);
            if (await exists(current)) await rename(current, join(failedStorage, name));
          }
        }
        for (const name of await storageEntries(recoveryStorage)) {
          await rename(join(recoveryStorage, name), join(storageRoot, name));
        }
        if (failedStorage) await rm(failedStorage, { recursive: true, force: true });
        await rm(recoveryStorage, { recursive: true, force: true });
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError.message : "storage rollback failed",
        );
      }
    }
    if (databaseSwapped) {
      try {
        await run("psql", [
          databaseUrl("postgres"),
          "-v",
          "ON_ERROR_STOP=1",
          "-c",
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('${currentDatabase}', '${recoveryDatabase}') AND pid <> pg_backend_pid(); BEGIN; ALTER DATABASE "${currentDatabase}" RENAME TO "${failedDatabase}"; ALTER DATABASE "${recoveryDatabase}" RENAME TO "${currentDatabase}"; COMMIT;`,
        ]);
        await run("psql", [
          databaseUrl("postgres"),
          "-v",
          "ON_ERROR_STOP=1",
          "-c",
          `DROP DATABASE "${failedDatabase}" WITH (FORCE)`,
        ]);
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError.message : "database rollback failed",
        );
      }
    }
    await run("psql", [
      databaseUrl("postgres"),
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `DROP DATABASE IF EXISTS "${restoredDatabase}" WITH (FORCE)`,
    ]).catch(() => undefined);
    await recordSecurityAudit({
      action: "operator.restore_failed",
      metadata: {
        target: backupId,
        result: "failure",
        origin: "system-cli",
        reason: error instanceof Error ? error.message.slice(0, 300) : "Restore failed",
        rollbackComplete: rollbackErrors.length === 0,
      },
    }).catch(() => undefined);
    if (rollbackErrors.length > 0) {
      const reason = error instanceof Error ? error.message : "Restore failed";
      throw new Error(`${reason}; rollback incomplete: ${rollbackErrors.join("; ")}`);
    }
    throw error;
  } finally {
    if (restoredStorage) await rm(restoredStorage, { recursive: true, force: true });
    if (directory) await rm(directory, { recursive: true, force: true });
    await release();
  }
}

export async function listBackups(): Promise<BackupManifest[]> {
  await mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const names = (await readdir(backupRoot)).filter((name) => name.endsWith(".manifest.json"));
  const manifests = await Promise.all(
    names.map(async (name) => {
      try {
        const value: unknown = JSON.parse(await readFile(join(backupRoot, name), "utf8"));
        return isValidBackupManifest(value) ? value : null;
      } catch {
        return null;
      }
    }),
  );
  return manifests
    .filter((value): value is BackupManifest => Boolean(value))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function isValidBackupManifest(value: unknown): value is BackupManifest {
  if (!value || typeof value !== "object") return false;
  const manifest = value as Partial<BackupManifest>;
  return (
    typeof manifest.backupId === "string" &&
    manifest.state === "complete" &&
    manifest.validation?.result === "passed" &&
    typeof manifest.archiveSizeBytes === "number" &&
    manifest.archiveSizeBytes > 0 &&
    typeof manifest.archiveSha256 === "string" &&
    /^[a-f0-9]{64}$/.test(manifest.archiveSha256) &&
    Array.isArray(manifest.components) &&
    manifest.components.length > 0 &&
    manifest.components.every(
      (entry) =>
        typeof entry.name === "string" &&
        typeof entry.file === "string" &&
        typeof entry.sizeBytes === "number" &&
        /^[a-f0-9]{64}$/.test(entry.sha256),
    )
  );
}

function weekKey(date: Date): string {
  const first = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return `${date.getUTCFullYear()}-${Math.ceil(((date.getTime() - first.getTime()) / 86400000 + first.getUTCDay() + 1) / 7)}`;
}

export async function applyRetention(): Promise<string[]> {
  const backups = await listBackups();
  if (backups.length <= 1) return [];
  const keep = retentionKeepIds(backups, {
    daily: env.BACKUP_DAILY_RETENTION,
    weekly: env.BACKUP_WEEKLY_RETENTION,
    monthly: env.BACKUP_MONTHLY_RETENTION,
  });
  const deleted: string[] = [];
  for (const item of backups) {
    if (keep.has(item.backupId)) continue;
    if (await exists(join(backupRoot, `.${item.backupId}.restore-lock`))) continue;
    await rm(join(backupRoot, `${item.backupId}.orrbit`), { force: true });
    await rm(join(backupRoot, `${item.backupId}.manifest.json`), { force: true });
    deleted.push(item.backupId);
  }
  return deleted;
}

export function retentionKeepIds(
  backups: BackupManifest[],
  retention: { daily: number; weekly: number; monthly: number },
): Set<string> {
  const ordered = [...backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (ordered.length === 0) return new Set();
  const keep = new Set(ordered.filter((item) => item.protected).map((item) => item.backupId));
  keep.add(ordered[0]!.backupId);
  const buckets = [
    { limit: retention.daily, key: (date: Date) => date.toISOString().slice(0, 10) },
    { limit: retention.weekly, key: weekKey },
    { limit: retention.monthly, key: (date: Date) => date.toISOString().slice(0, 7) },
  ];
  for (const bucket of buckets) {
    const seen = new Set<string>();
    for (const item of ordered) {
      const key = bucket.key(new Date(item.createdAt));
      if (seen.size >= bucket.limit || seen.has(key)) continue;
      seen.add(key);
      keep.add(item.backupId);
    }
  }
  return keep;
}

export function getBackupRuntime(): { enabled: boolean; activeOperation: string | null } {
  return { enabled: env.BACKUP_ENABLED, activeOperation };
}

export async function runScheduledBackupIfDue(now = new Date()): Promise<BackupManifest | null> {
  if (!env.BACKUP_ENABLED || activeOperation) return null;
  const [hour, minute] = env.BACKUP_SCHEDULE_UTC.split(":").map(Number);
  const due = new Date(now);
  due.setUTCHours(hour!, minute!, 0, 0);
  if (now < due) return null;
  const backups = await listBackups();
  const today = now.toISOString().slice(0, 10);
  if (backups.some((backup) => backup.kind === "scheduled" && backup.createdAt.startsWith(today))) {
    return null;
  }
  const backup = await createBackup("scheduled", false);
  const lastPassed = backups.find((item) => item.lastRestoreTest?.result === "passed");
  const restoreTestAge = lastPassed?.lastRestoreTest
    ? now.getTime() - new Date(lastPassed.lastRestoreTest.at).getTime()
    : Infinity;
  if (restoreTestAge > env.BACKUP_RESTORE_TEST_DAYS * 86_400_000) {
    await restoreTest(backup.backupId);
    return (await listBackups()).find((item) => item.backupId === backup.backupId) ?? backup;
  }
  return backup;
}
