import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { env } from "../../../config/env.js";
import { BadRequestError } from "../../../lib/errors.js";
import { getMediaTempRoot } from "../storage/index.js";
import { ffmpegAvailable, probeMedia, runProcess } from "./ffmpeg.js";

export interface ProcessedAudioResult {
  primary: Buffer;
  primaryMime: string;
  primaryExt: string;
  durationMs: number;
  audioCodec: string;
  audioBitrate: number;
  waveform: number[];
}

function downsampleWaveform(samples: number[], buckets = 64): number[] {
  if (samples.length === 0) return Array.from({ length: buckets }, () => 0);
  const out: number[] = [];
  const size = Math.max(1, Math.floor(samples.length / buckets));
  for (let i = 0; i < buckets; i++) {
    const slice = samples.slice(i * size, (i + 1) * size);
    const peak = slice.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    out.push(Math.min(1, peak));
  }
  return out;
}

async function extractWaveform(inputPath: string): Promise<number[]> {
  const rawPath = join(getMediaTempRoot(), `wave-${randomBytes(6).toString("hex")}.raw`);
  try {
    await runProcess("ffmpeg", [
      "-y",
      "-i",
      inputPath,
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "f32le",
      rawPath,
    ]);
    const raw = await readFile(rawPath);
    const samples: number[] = [];
    for (let i = 0; i + 4 <= raw.length; i += 4) {
      samples.push(raw.readFloatLE(i));
    }
    // Downsample raw PCM into a compact waveform for the client.
    const step = Math.max(1, Math.floor(samples.length / 4096));
    const reduced: number[] = [];
    for (let i = 0; i < samples.length; i += step) reduced.push(samples[i]!);
    return downsampleWaveform(reduced, 64);
  } finally {
    await rm(rawPath, { force: true });
  }
}

export async function processAudioBuffer(
  input: Buffer,
  opts: { voice?: boolean } = {},
): Promise<ProcessedAudioResult> {
  if (!(await ffmpegAvailable())) {
    throw new BadRequestError("Audio processing requires ffmpeg/ffprobe on the server");
  }

  const workDir = join(getMediaTempRoot(), `aud-${randomBytes(8).toString("hex")}`);
  await mkdir(workDir, { recursive: true });
  const inputPath = join(workDir, "input.bin");
  const outputPath = join(workDir, opts.voice ? "output.ogg" : "output.m4a");

  try {
    await writeFile(inputPath, input);
    const probe = await probeMedia(inputPath);
    if (!probe.durationMs) throw new BadRequestError("Invalid audio file");

    if (opts.voice) {
      await runProcess("ffmpeg", [
        "-y",
        "-i",
        inputPath,
        "-map_metadata",
        "-1",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "libopus",
        "-b:a",
        "24k",
        "-threads",
        String(env.FFMPEG_THREADS),
        outputPath,
      ]);
      const primary = await readFile(outputPath);
      const waveform = await extractWaveform(outputPath);
      return {
        primary,
        primaryMime: "audio/ogg",
        primaryExt: "ogg",
        durationMs: probe.durationMs,
        audioCodec: "opus",
        audioBitrate: 24_000,
        waveform,
      };
    }

    // Skip re-encode when already efficient AAC/Opus under size threshold.
    const alreadyGood =
      (probe.audioCodec === "aac" || probe.audioCodec === "opus") &&
      input.length < 8 * 1024 * 1024 &&
      (probe.audioBitrate ?? 0) > 0 &&
      (probe.audioBitrate ?? 0) <= 192_000;

    if (alreadyGood) {
      const waveform = await extractWaveform(inputPath);
      return {
        primary: input,
        primaryMime: probe.audioCodec === "opus" ? "audio/ogg" : "audio/mp4",
        primaryExt: probe.audioCodec === "opus" ? "ogg" : "m4a",
        durationMs: probe.durationMs,
        audioCodec: probe.audioCodec ?? "aac",
        audioBitrate: probe.audioBitrate ?? 128_000,
        waveform,
      };
    }

    await runProcess("ffmpeg", [
      "-y",
      "-i",
      inputPath,
      "-map_metadata",
      "-1",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      "-threads",
      String(env.FFMPEG_THREADS),
      outputPath,
    ]);
    const primary = await readFile(outputPath);
    const waveform = await extractWaveform(outputPath);
    return {
      primary,
      primaryMime: "audio/mp4",
      primaryExt: "m4a",
      durationMs: probe.durationMs,
      audioCodec: "aac",
      audioBitrate: 128_000,
      waveform,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
