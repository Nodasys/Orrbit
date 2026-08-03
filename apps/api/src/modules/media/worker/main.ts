import { env } from "../../../config/env.js";
import { disconnectPrisma } from "../../../lib/prisma.js";
import { disconnectRedis } from "../../../lib/redis.js";
import { processDueScheduledMessages } from "../../composer/scheduled.service.js";
import { expireTemporaryPolicies } from "../../composer/temporary.service.js";
import { areNonEssentialJobsPaused } from "../../operations/operations.service.js";
import { claimNextBulkJob, runBulkDownloadJob } from "../bulk-download.service.js";
import { runMediaCleanup } from "../cleanup.service.js";
import { claimNextJob, createWorkerId } from "../job-queue.js";
import { runMediaJob } from "../process.service.js";

const IMAGE_SLOTS = Math.max(1, env.IMAGE_WORKER_CONCURRENCY);
const VIDEO_SLOTS = Math.max(1, env.VIDEO_WORKER_CONCURRENCY);
const DOC_SLOTS = Math.max(1, env.DOCUMENT_WORKER_CONCURRENCY);

let runningImages = 0;
let runningVideos = 0;
let runningDocs = 0;
let runningBulk = 0;
let stopping = false;

export async function startMediaWorkerLoop(): Promise<void> {
  const workerId = createWorkerId();
  console.log(`[media-worker] started as ${workerId}`);

  const cleanupTimer = setInterval(() => {
    void areNonEssentialJobsPaused()
      .then((paused) => (paused ? undefined : runMediaCleanup({ dryRun: false, batchLimit: 100 })))
      .catch((err: unknown) => {
        console.error("[media-worker] cleanup failed", err instanceof Error ? err.message : err);
      });
    void areNonEssentialJobsPaused()
      .then((paused) => (paused ? undefined : expireTemporaryPolicies()))
      .catch((err: unknown) => {
        console.error(
          "[media-worker] temporary expire failed",
          err instanceof Error ? err.message : err,
        );
      });
  }, 15 * 60_000);

  // Higher priority than media: poll scheduled delivery frequently.
  const scheduledTimer = setInterval(() => {
    void areNonEssentialJobsPaused()
      .then((paused) => (paused ? undefined : processDueScheduledMessages(10)))
      .catch((err: unknown) => {
        console.error(
          "[media-worker] scheduled delivery failed",
          err instanceof Error ? err.message : err,
        );
      });
  }, 5_000);

  while (!stopping) {
    try {
      if (await areNonEssentialJobsPaused()) {
        await sleep(1_000);
        continue;
      }
      // Bulk archives are lowest priority and never starve messaging/media.
      if (runningBulk < 1) {
        const bulkId = await claimNextBulkJob();
        if (bulkId) {
          runningBulk += 1;
          void runBulkDownloadJob(bulkId)
            .catch((err: unknown) => {
              console.error(
                "[media-worker] bulk job failed",
                bulkId,
                err instanceof Error ? err.message : err,
              );
            })
            .finally(() => {
              runningBulk = Math.max(0, runningBulk - 1);
            });
        }
      }

      const canTake =
        runningImages + runningVideos + runningDocs < IMAGE_SLOTS + VIDEO_SLOTS + DOC_SLOTS;
      if (!canTake) {
        await sleep(250);
        continue;
      }
      const jobId = await claimNextJob(workerId);
      if (!jobId) {
        await sleep(750);
        continue;
      }
      const slot =
        runningVideos < VIDEO_SLOTS ? "video" : runningDocs < DOC_SLOTS ? "doc" : "image";
      if (slot === "video") runningVideos += 1;
      else if (slot === "doc") runningDocs += 1;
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
          if (slot === "video") runningVideos = Math.max(0, runningVideos - 1);
          else if (slot === "doc") runningDocs = Math.max(0, runningDocs - 1);
          else runningImages = Math.max(0, runningImages - 1);
        });
    } catch (err: unknown) {
      console.error("[media-worker] loop error", err instanceof Error ? err.message : err);
      await sleep(2000);
    }
  }

  clearInterval(cleanupTimer);
  clearInterval(scheduledTimer);
  while (runningImages + runningVideos + runningDocs + runningBulk > 0) {
    await sleep(100);
  }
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
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  try {
    await startMediaWorkerLoop();
  } finally {
    await disconnectPrisma();
    await disconnectRedis();
  }
}

const isDirect =
  Boolean(process.argv[1]?.includes("worker")) || process.env.ORRBIT_MEDIA_WORKER === "1";

if (isDirect) {
  void main();
}
