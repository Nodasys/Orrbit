import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../../../config/env.js";
import { BadRequestError } from "../../../lib/errors.js";
import { getMediaTempRoot } from "../storage/index.js";
import { ffmpegAvailable, probeMedia, runProcess } from "./ffmpeg.js";

export interface ProcessedVideoResult {
  primary: Buffer;
  primaryMime: string;
  primaryExt: string;
  poster: Buffer;
  durationMs: number;
  width: number;
  height: number;
  frameRate: number | null;
  videoCodec: string;
  audioCodec: string | null;
  usedAv1: boolean;
}

function scaleFilter(maxResolution: number): string {
  return `scale='min(${maxResolution},iw)':'min(${maxResolution},ih)':force_original_aspect_ratio=decrease`;
}

export async function processVideoBuffer(
  input: Buffer,
  onProgress?: (percent: number) => void,
): Promise<ProcessedVideoResult> {
  if (!(await ffmpegAvailable())) {
    throw new BadRequestError("Video processing requires ffmpeg/ffprobe on the server");
  }

  const workDir = join(getMediaTempRoot(), `vid-${randomBytes(8).toString("hex")}`);
  await mkdir(workDir, { recursive: true });
  const inputPath = join(workDir, "input.bin");
  const outputPath = join(workDir, "output.mp4");
  const posterPath = join(workDir, "poster.jpg");

  try {
    await writeFile(inputPath, input);
    const probe = await probeMedia(inputPath);
    if (!probe.durationMs || probe.durationMs > env.VIDEO_MAX_DURATION * 1000) {
      throw new BadRequestError("Video duration exceeds configured limit");
    }
    if (!probe.width || !probe.height) {
      throw new BadRequestError("Video has no video stream");
    }

    const fps = Math.min(probe.frameRate ?? 30, env.VIDEO_MAX_FPS);
    const useAv1 = env.VIDEO_AV1_ENABLED;
    onProgress?.(5);

    if (useAv1) {
      try {
        await runProcess(
          "ffmpeg",
          [
            "-y",
            "-i",
            inputPath,
            "-map_metadata",
            "-1",
            "-vf",
            `${scaleFilter(env.VIDEO_MAX_RESOLUTION)},fps=${fps}`,
            "-c:v",
            "libsvtav1",
            "-crf",
            "34",
            "-preset",
            "8",
            "-c:a",
            "libopus",
            "-b:a",
            "96k",
            "-movflags",
            "+faststart",
            "-threads",
            String(env.FFMPEG_THREADS),
            outputPath,
          ],
          env.MEDIA_PROCESSING_TIMEOUT_MS,
        );
        onProgress?.(80);
        await runProcess("ffmpeg", [
          "-y",
          "-i",
          outputPath,
          "-frames:v",
          "1",
          "-q:v",
          "4",
          posterPath,
        ]);
        const primary = await readFile(outputPath);
        const poster = await readFile(posterPath);
        return {
          primary,
          primaryMime: "video/mp4",
          primaryExt: "mp4",
          poster,
          durationMs: probe.durationMs,
          width: Math.min(probe.width, env.VIDEO_MAX_RESOLUTION),
          height: Math.min(probe.height, env.VIDEO_MAX_RESOLUTION),
          frameRate: fps,
          videoCodec: "av1",
          audioCodec: "opus",
          usedAv1: true,
        };
      } catch {
        if (!env.VIDEO_H264_FALLBACK) throw new BadRequestError("AV1 encoding failed");
      }
    }

    await runProcess(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputPath,
        "-map_metadata",
        "-1",
        "-vf",
        `${scaleFilter(env.VIDEO_MAX_RESOLUTION)},fps=${fps}`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "28",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        "-threads",
        String(env.FFMPEG_THREADS),
        outputPath,
      ],
      env.MEDIA_PROCESSING_TIMEOUT_MS,
    );
    onProgress?.(85);
    await runProcess("ffmpeg", [
      "-y",
      "-ss",
      "00:00:01",
      "-i",
      inputPath,
      "-frames:v",
      "1",
      "-q:v",
      "4",
      posterPath,
    ]);
    const primary = await readFile(outputPath);
    const poster = await readFile(posterPath);
    onProgress?.(95);
    return {
      primary,
      primaryMime: "video/mp4",
      primaryExt: "mp4",
      poster,
      durationMs: probe.durationMs,
      width: Math.min(probe.width, env.VIDEO_MAX_RESOLUTION),
      height: Math.min(probe.height, env.VIDEO_MAX_RESOLUTION),
      frameRate: fps,
      videoCodec: "h264",
      audioCodec: "aac",
      usedAv1: false,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
