import {
  type BackupKind,
  createBackup,
  listBackups,
  restoreBackup,
  restoreTest,
  verifyBackup,
} from "./backup.service.js";

async function main(): Promise<void> {
  const [command = "list", value, ...flags] = process.argv.slice(2);
  if (command === "create") {
    const kind = (value ?? "manual") as BackupKind;
    const manifest = await createBackup(
      kind,
      flags.includes("--protected") || kind !== "scheduled",
    );
    console.log(manifest.backupId);
    return;
  }
  if (command === "verify" && value) {
    await verifyBackup(value);
    console.log(`Verified ${value}`);
    return;
  }
  if (command === "restore-test" && value) {
    const result = await restoreTest(value);
    console.log(`Restore test passed for ${result.backupId}`);
    return;
  }
  if (command === "restore" && value && flags.includes("--writes-stopped")) {
    const result = await restoreBackup(value, {
      writesStopped: true,
      restoreStorage: !flags.includes("--database-only"),
      restoreConfig: flags.includes("--with-config"),
    });
    console.log(JSON.stringify(result));
    return;
  }
  if (command === "list") {
    console.log(JSON.stringify(await listBackups(), null, 2));
    return;
  }
  throw new Error(
    "Usage: backup.cli.ts create [manual|scheduled|pre_update|safety] [--protected] | verify <id> | restore-test <id> | restore <id> --writes-stopped [--database-only] [--with-config] | list",
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
