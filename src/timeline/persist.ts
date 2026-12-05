import type { TimelineProject } from "./project.js";

export const EDITOR_BURST_MS = 250;

export interface EditorBurst<T> {
  origin: T;
  latest: T;
}

export function clipPreviewFiles(
  clips: Array<{ file?: string }> | undefined
): string[] {
  return [
    ...new Set(
      (clips ?? []).map((clip) => clip.file).filter((file): file is string =>
        Boolean(file)
      )
    )
  ].sort();
}

const STREAMED_PREVIEW_EXTENSIONS = new Set([
  ".mp4",
  ".mov",
  ".webm",
  ".mp3",
  ".wav",
  ".m4a"
]);

/**
 * Video and audio are streamed to the preview (byte ranges) instead of being
 * inlined as base64: backgrounds can be hundreds of MB. Images stay inline,
 * they are small and the topic title card is generated on request.
 */
export function isStreamedPreviewFile(file: string): boolean {
  const match = /\.[^./\\]+$/.exec(file.trim().toLowerCase());
  return match ? STREAMED_PREVIEW_EXTENSIONS.has(match[0]) : false;
}

export function missingPreviewFiles(
  current: Record<string, string>,
  needed: string[]
): string[] {
  return needed.filter((source) => !current[source]);
}

export function mergePreviewAssetMap(
  current: Record<string, string>,
  needed: string[],
  loaded: Array<readonly [string, string]>
): Record<string, string> {
  const incoming = Object.fromEntries(loaded);
  const next: Record<string, string> = {};
  for (const source of needed) {
    const url = incoming[source] ?? current[source];
    if (url) {
      next[source] = url;
    }
  }
  return next;
}

export function previewFilesChanged(
  previous: string[],
  next: string[]
): boolean {
  if (previous.length !== next.length) {
    return true;
  }
  const left = [...previous].sort();
  const right = [...next].sort();
  return left.some((file, index) => file !== right[index]);
}

function comboStampSignature(
  clips: TimelineProject["clips"] | undefined
): string {
  return (clips ?? [])
    .filter((clip) => clip.trackId === "meme" || clip.trackId === "video")
    .map(
      (clip) =>
        `${clip.commentIndex ?? ""}:${clip.comboId ?? ""}:${clip.comboLocked ? 1 : 0}`
    )
    .sort()
    .join("|");
}

export function comboStampNeeded(
  previous: TimelineProject | undefined,
  next: TimelineProject
): boolean {
  if (!previous) {
    return true;
  }
  return comboStampSignature(previous.clips) !== comboStampSignature(next.clips);
}

export function startEditorBurst<T>(origin: T, latest: T): EditorBurst<T> {
  return { origin, latest };
}

export function continueEditorBurst<T>(
  burst: EditorBurst<T> | undefined,
  origin: T,
  latest: T
): EditorBurst<T> {
  if (!burst) {
    return startEditorBurst(origin, latest);
  }
  return { origin: burst.origin, latest };
}

export function flushEditorBurst<T>(
  burst: EditorBurst<T> | undefined,
  equal: (left: T, right: T) => boolean
): EditorBurst<T> | undefined {
  if (!burst || equal(burst.origin, burst.latest)) {
    return undefined;
  }
  return burst;
}
