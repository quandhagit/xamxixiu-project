import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { resolveFfmpegPath } from "../binaries.js";
import { readMediaDuration } from "../media-duration.js";

const execFileAsync = promisify(execFile);

export function isInsideDirectory(
  root: string,
  candidate: string
): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  return resolvedCandidate === resolvedRoot ||
    resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`);
}

/**
 * Paths a timeline file may point at, limited to the project folder and the
 * asset library. The first one that exists wins; the first allowed one is
 * returned when none exists yet.
 */
export async function resolveProjectMediaPath(
  projectDirectory: string,
  libraryRoot: string,
  projectId: string,
  sourcePath: string
): Promise<string> {
  const projectDir = path.resolve(projectDirectory);
  const library = path.resolve(libraryRoot);
  const normalized = sourcePath.replaceAll("\\", "/");
  const projectPrefix = `projects/${projectId}/`;
  const candidates = [
    path.resolve(sourcePath),
    path.resolve(projectDir, sourcePath),
    path.resolve(library, sourcePath)
  ];
  if (normalized.startsWith(projectPrefix)) {
    candidates.push(
      path.resolve(projectDir, normalized.slice(projectPrefix.length))
    );
  }
  if (normalized.startsWith("assets/")) {
    candidates.push(
      path.resolve(library, normalized.slice("assets/".length)),
      path.resolve(process.cwd(), normalized)
    );
  }
  const allowed = candidates.filter(
    (candidate) =>
      isInsideDirectory(projectDir, candidate) ||
      isInsideDirectory(library, candidate)
  );
  if (allowed.length === 0) {
    throw new Error(
      "Preview asset path is outside the project/assets directories"
    );
  }
  for (const candidate of allowed) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try the next resolved path.
    }
  }
  return allowed[0]!;
}

export interface BackgroundFilmstrip {
  /** One JPEG with `count` frames side by side, as a data URL. */
  image: string;
  count: number;
  /** Real length of the video in seconds. */
  duration: number;
}

const FILMSTRIP_FRAME_WIDTH = 120;
const filmstripJobs = new Map<string, Promise<BackgroundFilmstrip>>();

/** Middle of each of `count` equal slices of the video. */
export function filmstripTimes(duration: number, count: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0 || count <= 0) {
    return [];
  }
  const slice = duration / count;
  return Array.from({ length: count }, (_, i) => slice * (i + 0.5));
}

/**
 * Builds the picker filmstrip with one FFmpeg call: each input seeks to its
 * frame (fast keyframe seek), frames are scaled down and stacked
 * horizontally. The JPEG is cached on disk next to the project.
 */
export async function createBackgroundFilmstrip(
  projectDirectory: string,
  videoFile: string,
  count: number
): Promise<BackgroundFilmstrip> {
  const safeCount = Math.max(1, Math.min(24, Math.round(count)));
  const stats = await fs.stat(videoFile);
  const key = createHash("sha1")
    .update(`${videoFile}|${stats.size}|${stats.mtimeMs}|${safeCount}`)
    .digest("hex")
    .slice(0, 16);
  const cacheDir = path.join(projectDirectory, "cache");
  const output = path.join(cacheDir, `background-filmstrip-${key}.jpg`);
  const meta = `${output}.json`;

  const pending = filmstripJobs.get(output);
  if (pending) {
    return pending;
  }
  const job = (async (): Promise<BackgroundFilmstrip> => {
    try {
      const [bytes, saved] = await Promise.all([
        fs.readFile(output),
        fs.readFile(meta, "utf-8")
      ]);
      const { duration } = JSON.parse(saved) as { duration: number };
      return {
        image: `data:image/jpeg;base64,${bytes.toString("base64")}`,
        count: safeCount,
        duration
      };
    } catch {
      // Not cached yet.
    }

    const duration = await readMediaDuration(videoFile);
    const times = filmstripTimes(duration, safeCount);
    if (times.length === 0) {
      throw new Error("Background video has no duration");
    }
    await fs.mkdir(cacheDir, { recursive: true });
    // Thumbnails don't need the exact frame: take the nearest keyframe and
    // decode only keyframes, which is far faster on long, large videos.
    const inputs = times.flatMap((time) => [
      "-noaccurate_seek",
      "-skip_frame",
      "nokey",
      "-ss",
      time.toFixed(3),
      "-i",
      videoFile
    ]);
    const scaled = times
      .map(
        (_time, index) =>
          `[${index}:v:0]scale=${FILMSTRIP_FRAME_WIDTH}:-2,setsar=1[f${index}]`
      )
      .join(";");
    const stack = times.length > 1
      ? `${times.map((_time, index) => `[f${index}]`).join("")}hstack=inputs=${times.length}[out]`
      : "[f0]null[out]";
    const temporary = `${output}.${process.pid}.tmp.jpg`;
    await execFileAsync(
      resolveFfmpegPath(),
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        ...inputs,
        "-filter_complex",
        `${scaled};${stack}`,
        "-map",
        "[out]",
        "-frames:v",
        "1",
        "-q:v",
        "5",
        temporary
      ],
      { maxBuffer: 4 * 1024 * 1024, windowsHide: true }
    );
    await fs.rename(temporary, output);
    await fs.writeFile(meta, JSON.stringify({ duration }), "utf-8");
    const bytes = await fs.readFile(output);
    return {
      image: `data:image/jpeg;base64,${bytes.toString("base64")}`,
      count: safeCount,
      duration
    };
  })().finally(() => {
    filmstripJobs.delete(output);
  });
  filmstripJobs.set(output, job);
  return job;
}
