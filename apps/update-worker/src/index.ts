import { ensureDataDirectories } from "./paths.js";
import { recoverInterruptedOperation } from "./recovery.js";
import { startServer } from "./server.js";
import { logger } from "./logger.js";
import { fileStore } from "./state/file-store.js";
import { config } from "./config.js";

async function main(): Promise<void> {
  await ensureDataDirectories();
  await recoverInterruptedOperation();

  const workerConfig = await fileStore.loadConfig();
  if (workerConfig.channel !== config.channel) {
    await fileStore.saveConfig({ ...workerConfig, channel: config.channel });
  }

  await startServer();
}

main().catch((error: unknown) => {
  logger.error("Update worker failed to start", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
