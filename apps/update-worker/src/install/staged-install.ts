import { access, copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { logger } from "../logger.js";
import { paths, releaseDirFor } from "../paths.js";

const ALLOWED_OPERATIONS = [
  "write_version",
  "copy_release_files",
  "run_prisma_migrate_marker",
] as const;

const writeVersionOpSchema = z.object({
  type: z.literal("write_version"),
  version: z.string().min(1).max(32),
});

const copyReleaseFilesOpSchema = z.object({
  type: z.literal("copy_release_files"),
  source: z.string().default("."),
  exclude: z.array(z.string()).optional(),
});

const prismaMigrateMarkerOpSchema = z.object({
  type: z.literal("run_prisma_migrate_marker"),
  migrationId: z.string().min(1).max(128),
});

const installPlanSchema = z.object({
  version: z.string().min(1).max(32),
  operations: z
    .array(
      z.discriminatedUnion("type", [
        writeVersionOpSchema,
        copyReleaseFilesOpSchema,
        prismaMigrateMarkerOpSchema,
      ]),
    )
    .min(1),
});

export type InstallPlan = z.infer<typeof installPlanSchema>;

export class InstallValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallValidationError";
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function validatePackageStructure(stagingDir: string): Promise<InstallPlan> {
  const required = ["manifest.json", "VERSION", "install-plan.json"];
  for (const file of required) {
    if (!(await fileExists(join(stagingDir, file)))) {
      throw new InstallValidationError(`Package missing required file: ${file}`);
    }
  }

  const installPlanRaw = await readFile(join(stagingDir, "install-plan.json"), "utf8");
  const installPlan = installPlanSchema.parse(JSON.parse(installPlanRaw));

  for (const operation of installPlan.operations) {
    if (!ALLOWED_OPERATIONS.includes(operation.type)) {
      throw new InstallValidationError(`Disallowed operation: ${operation.type}`);
    }
  }

  const versionInPackage = (await readFile(join(stagingDir, "VERSION"), "utf8")).trim();
  if (versionInPackage !== installPlan.version) {
    throw new InstallValidationError("VERSION file does not match install-plan version");
  }

  return installPlan;
}

export async function applyInstallPlan(
  stagingDir: string,
  installPlan: InstallPlan,
): Promise<string> {
  const releaseDir = releaseDirFor(installPlan.version);
  await mkdir(releaseDir, { recursive: true });

  for (const operation of installPlan.operations) {
    switch (operation.type) {
      case "copy_release_files": {
        const source = join(stagingDir, operation.source);
        const { readdir } = await import("node:fs/promises");
        const entries = await readdir(source, { withFileTypes: true });
        for (const entry of entries) {
          if (operation.exclude?.includes(entry.name)) {
            continue;
          }
          await cp(join(source, entry.name), join(releaseDir, entry.name), {
            recursive: true,
            force: true,
          });
        }
        logger.info("Copied release files", { source, releaseDir });
        break;
      }
      case "write_version": {
        await writeFile(paths.versionFile, `${operation.version}\n`, "utf8");
        await writeFile(join(releaseDir, "VERSION"), `${operation.version}\n`, "utf8");
        logger.info("Wrote VERSION", { version: operation.version });
        break;
      }
      case "run_prisma_migrate_marker": {
        const markerPath = join(releaseDir, ".prisma-migrate-required");
        await writeFile(
          markerPath,
          JSON.stringify(
            {
              migrationId: operation.migrationId,
              createdAt: new Date().toISOString(),
            },
            null,
            2,
          ),
          "utf8",
        );
        logger.info("Created prisma migrate marker", { migrationId: operation.migrationId });
        break;
      }
      default: {
        const _exhaustive: never = operation;
        throw new InstallValidationError(
          `Unhandled operation: ${(_exhaustive as { type: string }).type}`,
        );
      }
    }
  }

  await copyFile(join(stagingDir, "manifest.json"), join(releaseDir, "manifest.json"));
  return releaseDir;
}

export async function switchCurrentPointer(
  version: string,
  previousVersion: string | null,
): Promise<void> {
  await mkdir(paths.releasesDir, { recursive: true });
  await writeFile(paths.currentPointerFile, `${version}\n`, "utf8");
  if (previousVersion) {
    await writeFile(paths.previousPointerFile, `${previousVersion}\n`, "utf8");
  }
  logger.info("Switched release pointers", { current: version, previous: previousVersion });
}

export async function readCurrentPointer(): Promise<string | null> {
  try {
    const raw = await readFile(paths.currentPointerFile, "utf8");
    return raw.trim() || null;
  } catch {
    return null;
  }
}

export async function readPreviousPointer(): Promise<string | null> {
  try {
    const raw = await readFile(paths.previousPointerFile, "utf8");
    return raw.trim() || null;
  } catch {
    return null;
  }
}
