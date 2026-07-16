import { env } from "../../../config/env.js";
import { claimNextJob, createWorkerId } from "../job-queue.js";
import { runMediaJob } from "../process.service.js";
import { runMediaCleanup } from "../cleanup.service.js";
import { processDueScheduledMessages } from "../../composer/scheduled.service.js";
import { expireTemporaryPolicies } from "../../composer/temporary.service.js";

const IMAGE_SLOTS = Math.max(1, env.IMAGE_WORKER_CONCURRENCY);
const VIDEO_SLOTS = Math.max(1, env.VIDEO_WORKER_CONCURRENCY);

let runningImages = 0;
let runningVideos = 0;
let stopping = false;

export async function startMediaWorkerLoop(): Promise<void> {
  const workerId = createWorkerId();
  console.log(`[media-worker] started as ${workerId}`);

  const cleanupTimer = setInterval(() => {
    void runMediaCleanup().catch((err: unknown) => {
      console.error("[media-worker] cleanup failed", err instanceof Error ? err.message : err);
    });
    void expireTemporaryPolicies().catch((err: unknown) => {
      console.error("[media-worker] temporary expire failed", err instanceof Error ? err.message : err);
    });
  }, 15 * 60_000);

  // Higher priority than media: poll scheduled delivery frequently.
  const scheduledTimer = setInterval(() => {
    void processDueScheduledMessages(10).catch((err: unknown) => {
      console.error("[media-worker] scheduled delivery failed", err instanceof Error ? err.message : err);
    });
  }, 5_000);

  while (!stopping) {
    try {
      const canTake = runningImages + runningVideos < IMAGE_SLOTS + VIDEO_SLOTS;
      if (!canTake) {
        await sleep(250);
        continue;
      }
      const jobId = await claimNextJob(workerId);
      if (!jobId) {
        await sleep(750);
        continue;
      }
      const isHeavy = runningVideos < VIDEO_SLOTS;
      if (isHeavy) runningVideos += 1;
      else runningImages += 1;

      void runMediaJob(jobId)
        .catch((err: unknown) => {
          console.error(
            "[media-worker] job failed",
            jobId,
            err instanceof Error ? err.message : err,
          );
        })
        .finally(() => {
          if (isHeavy) runningVideos = Math.max(0, runningVideos - 1);
          else runningImages = Math.max(0, runningImages - 1);
        });
    } catch (err: unknown) {
      console.error("[media-worker] loop error", err instanceof Error ? err.message : err);
      await sleep(2000);
    }
  }

  clearInterval(cleanupTimer);
  clearInterval(scheduledTimer);
}

export function stopMediaWorkerLoop(): void {
  stopping = true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const shutdown = () => {
    stopMediaWorkerLoop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  await startMediaWorkerLoop();
}

const isDirect =
  Boolean(process.argv[1]?.includes("worker")) || process.env.ORRBIT_MEDIA_WORKER === "1";

if (isDirect) {
  void main();
}
