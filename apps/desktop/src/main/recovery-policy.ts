export function recoveryForLaunch(input: {
  previousCleanExit: boolean;
  startupFailures: number;
  safeModeRequested: boolean;
}): { startupFailures: number; safeMode: boolean } {
  const startupFailures = Math.min(
    20,
    Math.max(0, input.startupFailures) + (input.previousCleanExit ? 0 : 1),
  );
  return {
    startupFailures,
    safeMode: input.safeModeRequested || startupFailures >= 3,
  };
}

export function rendererRecoveryAction(
  rendererRecoveries: number,
  safeMode: boolean,
): "reload" | "safe-relaunch" {
  return rendererRecoveries <= 2 && !safeMode ? "reload" : "safe-relaunch";
}
