/**
 * Turns an asset file into what a vision model can take: one JPEG (an
 * image, or 3 frames of a video side by side) and, for videos and SFX, a
 * short mono MP3 so the model can hear the spoken line or the sound.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import type { Asset } from "../assets/library.js";
import { resolveFfmpegPath } from "../binaries.js";
import { readMediaDuration } from "../media-duration.js";

const execFileAsync = promisify(execFile);

/** Long side of a sent image, px. Enough to read captions, small to send. */
const IMAGE_SIZE = 768;
/** Width of each video frame in the strip, px. */
const FRAME_WIDTH = 384;
/** Longest audio sent, seconds. Meme lines are short. */
const AUDIO_SECONDS = 20;

export interface AssetMediaInput {
  /** data:image/jpeg;base64,… or undefined when there is nothing to show. */
  image?: string;
  /** Base64 MP3, or undefined (no audio track, or an image). */
  audio?: string;
  /** What the image is, for the prompt. */
  imageNote?: string;
}

/** Where to take video frames: early, middle, late; never past the end. */
export function videoFrameTimes(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) {
    return [0];
  }
  return [0.15, 0.5, 0.85].map((part) =>
    Number(Math.min(duration - 0.05, duration * part).toFixed(3))
  ).map((time) => Math.max(0, time));
}

async function withTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "xamxixiu-spec-"));
  try {
    return await work(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function imageInput(file: string): Promise<string> {
  // First frame of a GIF/WebP animation; flatten transparency on white.
  const bytes = await sharp(file, { animated: false })
    .rotate()
    .resize(IMAGE_SIZE, IMAGE_SIZE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 82 })
    .toBuffer();
  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}

async function videoFrames(file: string, dir: string): Promise<string> {
  const duration = await readMediaDuration(file).catch(() => 0);
  const times = videoFrameTimes(duration);
  const inputs = times.flatMap((time) => ["-ss", time.toFixed(3), "-i", file]);
  const scaled = times
    .map((_time, index) => `[${index}:v:0]scale=${FRAME_WIDTH}:-2,setsar=1[f${index}]`)
    .join(";");
  const stack = times.length > 1
    ? `${times.map((_time, index) => `[f${index}]`).join("")}hstack=inputs=${times.length}[out]`
    : "[f0]null[out]";
  const output = path.join(dir, "frames.jpg");
  await execFileAsync(
    resolveFfmpegPath(),
    [
      "-hide_banner", "-loglevel", "error", "-y",
      ...inputs,
      "-filter_complex", `${scaled};${stack}`,
      "-map", "[out]", "-frames:v", "1", "-q:v", "4",
      output
    ],
    { maxBuffer: 8 * 1024 * 1024, windowsHide: true }
  );
  const bytes = await fs.readFile(output);
  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}

/** Mono 16 kHz MP3 of the first seconds; undefined when there is no audio. */
async function audioClip(file: string, dir: string): Promise<string | undefined> {
  const output = path.join(dir, "audio.mp3");
  try {
    await execFileAsync(
      resolveFfmpegPath(),
      [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", file,
        "-vn", "-map", "0:a:0?", "-t", String(AUDIO_SECONDS),
        "-ac", "1", "-ar", "16000", "-b:a", "48k",
        output
      ],
      { maxBuffer: 8 * 1024 * 1024, windowsHide: true }
    );
    const bytes = await fs.readFile(output);
    return bytes.length > 0 ? bytes.toString("base64") : undefined;
  } catch {
    return undefined;
  }
}

export async function assetMediaInput(asset: Asset): Promise<AssetMediaInput> {
  if (asset.mediaKind === "image") {
    return { image: await imageInput(asset.file), imageNote: "the meme image" };
  }
  return withTempDir(async (dir) => {
    if (asset.mediaKind === "video") {
      const [image, audio] = await Promise.all([
        videoFrames(asset.file, dir).catch(() => undefined),
        audioClip(asset.file, dir)
      ]);
      return {
        image,
        audio,
        imageNote: "3 frames of the video meme, left to right: start, middle, end"
      };
    }
    return { audio: await audioClip(asset.file, dir) };
  });
}
