import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { env } from "../../../config/env.js";

export async function ffmpegAvailable(): Promise<boolean> {
  try {
    await runProcess("ffmpeg", ["-version"], 10_000);
    await runProcess("ffprobe", ["-version"], 10_000);
    return true;
  } catch {
    return false;
  }
}

export function runProcess(
  command: string,
  args: string[],
  timeoutMs = env.MEDIA_PROCESSING_TIMEOUT_MS,
  onProgress?: (percent: number) => void,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${command} timed out`));
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      if (onProgress) {
        const match = text.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        if (match) {
          // Progress is approximate without duration context; callers map if needed.
          onProgress(0);
        }
      }
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export interface ProbeResult {
  durationMs: number;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  audioBitrate: number | null;
  rotation: number;
}

export async function probeMedia(filePath: string): Promise<ProbeResult> {
  const { stdout } = await runProcess("ffprobe", [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);
  const data = JSON.parse(stdout) as {
    format?: { duration?: string; bit_rate?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      bit_rate?: string;
      tags?: { rotate?: string };
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };

  const video = data.streams?.find((s) => s.codec_type === "video");
  const audio = data.streams?.find((s) => s.codec_type === "audio");
  let frameRate: number | null = null;
  if (video?.avg_frame_rate && video.avg_frame_rate.includes("/")) {
    const [a, b] = video.avg_frame_rate.split("/").map(Number);
    if (a && b) frameRate = a / b;
  }
  const rotation =
    Number(video?.tags?.rotate ?? 0) ||
    Number(video?.side_data_list?.find((s) => s.rotation != null)?.rotation ?? 0) ||
    0;

  return {
    durationMs: Math.round(Number(data.format?.duration ?? 0) * 1000),
    width: video?.width ?? null,
    height: video?.height ?? null,
    frameRate,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    audioBitrate: audio?.bit_rate ? Number(audio.bit_rate) : null,
    rotation,
  };
}
