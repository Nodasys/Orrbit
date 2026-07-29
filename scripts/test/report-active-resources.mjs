const delayMs = Number(process.env.ORRBIT_ACTIVE_RESOURCE_DELAY_MS ?? 10_000);

const timer = setTimeout(() => {
  const file = process.argv.at(-1) ?? "test-runner";
  console.error(
    `[active-resources] ${file}: ${JSON.stringify(process.getActiveResourcesInfo().sort())}`,
  );
  process.exit(86);
}, delayMs);

timer.unref();
