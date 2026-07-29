import { startApiRuntime } from "./runtime.js";

startApiRuntime()
  .then((runtime) => {
    let shutdown: Promise<void> | null = null;
    const stop = (signal: string) => {
      if (shutdown) return;
      runtime.app.log.info(`Received ${signal}, shutting down...`);
      shutdown = runtime.stop().catch((error) => {
        runtime.app.log.error(error);
        process.exitCode = 1;
      });
    };
    process.once("SIGINT", () => stop("SIGINT"));
    process.once("SIGTERM", () => stop("SIGTERM"));
  })
  .catch((err) => {
    console.error("Failed to start Orrbit API:", err);
    process.exitCode = 1;
  });
