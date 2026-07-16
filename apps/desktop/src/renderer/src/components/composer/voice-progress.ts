/** Progress 0–1 from media clock + known length. */
export function voiceProgress(currentSec: number, totalSec: number): number {
  if (!(totalSec > 0) || !Number.isFinite(currentSec)) return 0;
  return Math.min(1, Math.max(0, currentSec / totalSec));
}
