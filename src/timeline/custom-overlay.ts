import type {
  TimelineClip,
  TimelineProject,
  TimelineProjectTrackId
} from "./project.js";

/** Same sentinel as TOPIC_POST_COMMENT_INDEX; inlined so Next can bundle this file. */
const TOPIC_POST_COMMENT_INDEX = -1;

export const CUSTOM_OVERLAY_TRACKS = new Set<string>(["meme", "video", "sfx"]);
export const CUSTOM_MIN_DURATION = 0.05;
const DEFAULT_CUSTOM_DURATION = 1;

function roundTime(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cloneTimelineProject(project: TimelineProject): TimelineProject {
  return JSON.parse(JSON.stringify(project)) as TimelineProject;
}

function recomputeTotalDuration(project: TimelineProject): TimelineProject {
  const end = project.clips.reduce(
    (max, clip) => Math.max(max, clip.start + clip.duration),
    0
  );
  return {
    ...project,
    totalDuration: Math.max(end, 1)
  };
}

const BED_TRACK_IDS = new Set(["background", "music", "watermark"]);

export interface SceneContentWindow {
  id: string;
  start: number;
  end: number;
  kind: "topic" | "comment";
  commentIndexes: number[];
}

export function isCustomOverlay(clip: {
  origin?: string;
  trackId: string;
}): boolean {
  return clip.origin === "custom" && CUSTOM_OVERLAY_TRACKS.has(clip.trackId);
}

export function isCustomOverlayTrack(
  trackId: string
): trackId is "meme" | "video" | "sfx" {
  return CUSTOM_OVERLAY_TRACKS.has(trackId);
}

export function customAddLabel(trackId: "meme" | "video" | "sfx"): string {
  if (trackId === "sfx") {
    return "Thêm custom SFX";
  }
  if (trackId === "video") {
    return "Thêm custom video";
  }
  return "Thêm custom meme";
}

function isVideoFile(file: string): boolean {
  return [".mp4", ".mov", ".webm", ".mkv"].some((extension) =>
    file.toLowerCase().endsWith(extension)
  );
}

function clipLabel(file: string): string {
  return file.split(/[\\/]/).pop() ?? file;
}

function sceneKeyFromClip(clip: {
  trackId: string;
  commentIndex?: number | null;
}): string | undefined {
  if (BED_TRACK_IDS.has(clip.trackId)) {
    return undefined;
  }
  if (clip.trackId === "title-card") {
    return "topic";
  }
  if (
    clip.commentIndex === null ||
    clip.commentIndex === TOPIC_POST_COMMENT_INDEX
  ) {
    return "topic";
  }
  if (typeof clip.commentIndex === "number" && clip.commentIndex >= 0) {
    return `c:${clip.commentIndex}`;
  }
  return undefined;
}

function mergeOverlappingCommentWindows(
  bands: SceneContentWindow[]
): SceneContentWindow[] {
  const merged: SceneContentWindow[] = [];
  for (const band of bands) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.kind === "comment" &&
      band.kind === "comment" &&
      band.start < last.end - 0.0001
    ) {
      last.end = Math.max(last.end, band.end);
      last.commentIndexes = [
        ...new Set([...last.commentIndexes, ...band.commentIndexes])
      ].sort((left, right) => left - right);
      last.id = `${last.id}+${band.id}`;
      continue;
    }
    merged.push({
      ...band,
      commentIndexes: [...band.commentIndexes]
    });
  }
  return merged;
}

export function sceneContentBands(
  project: TimelineProject
): SceneContentWindow[] {
  const groups = new Map<string, TimelineClip[]>();
  for (const clip of project.clips) {
    if (isCustomOverlay(clip)) {
      continue;
    }
    const key = sceneKeyFromClip(clip);
    if (!key) {
      continue;
    }
    const members = groups.get(key) ?? [];
    members.push(clip);
    groups.set(key, members);
  }

  const bands: SceneContentWindow[] = [];
  for (const [id, members] of groups) {
    let start = Number.POSITIVE_INFINITY;
    let end = 0;
    const indexes: number[] = [];
    for (const clip of members) {
      start = Math.min(start, clip.start);
      end = Math.max(end, clip.start + clip.duration);
      if (typeof clip.commentIndex === "number" && clip.commentIndex >= 0) {
        indexes.push(clip.commentIndex);
      }
    }
    if (!Number.isFinite(start) || end <= start) {
      continue;
    }
    const kind = id === "topic" ? "topic" : "comment";
    const commentIndexes = [...new Set(indexes)].sort(
      (left, right) => left - right
    );
    bands.push({
      id,
      kind,
      start,
      end,
      commentIndexes
    });
  }

  bands.sort((left, right) => left.start - right.start || left.end - right.end);
  return mergeOverlappingCommentWindows(bands);
}

export function sceneWindowAt(
  project: TimelineProject,
  time: number
): SceneContentWindow | undefined {
  return sceneContentBands(project).find(
    (band) => time >= band.start - 0.0001 && time < band.end - 0.0001
  );
}

export function sceneWindowForClip(
  project: TimelineProject,
  clip: {
    commentIndex?: number | null;
    trackId?: string;
  }
): SceneContentWindow | undefined {
  const bands = sceneContentBands(project);
  if (
    clip.commentIndex === null ||
    clip.commentIndex === TOPIC_POST_COMMENT_INDEX ||
    clip.trackId === "title-card"
  ) {
    return bands.find((band) => band.kind === "topic");
  }
  if (typeof clip.commentIndex === "number" && clip.commentIndex >= 0) {
    return bands.find((band) => band.commentIndexes.includes(clip.commentIndex!));
  }
  return undefined;
}

export function commentIndexForWindow(
  window: SceneContentWindow
): number {
  if (window.kind === "topic") {
    return TOPIC_POST_COMMENT_INDEX;
  }
  return window.commentIndexes[0] ?? 0;
}

export function customKeepsSourceDuration(clip: {
  origin?: string;
  trackId: string;
  file?: string;
  kind?: string;
}): boolean {
  if (!isCustomOverlay(clip)) {
    return false;
  }
  return (
    clip.trackId === "sfx" ||
    clip.trackId === "video" ||
    clip.kind === "video" ||
    Boolean(clip.file && isVideoFile(clip.file))
  );
}

export function clampClipToSceneWindow(
  start: number,
  duration: number,
  window: SceneContentWindow
): { start: number; duration: number } {
  const span = roundTime(window.end - window.start);
  if (span < CUSTOM_MIN_DURATION) {
    return { start: roundTime(window.start), duration: 0 };
  }
  const dur = roundTime(
    Math.min(Math.max(CUSTOM_MIN_DURATION, duration), span)
  );
  let nextStart = start;
  if (nextStart < window.start) {
    nextStart = window.start;
  }
  if (nextStart + dur > window.end) {
    nextStart = window.end - dur;
  }
  return {
    start: roundTime(nextStart),
    duration: dur
  };
}

export function placeCustomClip(
  start: number,
  duration: number,
  window: SceneContentWindow,
  keepSourceDuration = false
): { start: number; duration: number } {
  if (!keepSourceDuration) {
    return clampClipToSceneWindow(start, duration, window);
  }
  const dur = roundTime(Math.max(CUSTOM_MIN_DURATION, duration));
  const maxStart = roundTime(
    Math.max(window.start, window.end - CUSTOM_MIN_DURATION)
  );
  return {
    start: roundTime(Math.min(Math.max(start, window.start), maxStart)),
    duration: dur
  };
}

function applyWindowToClip(
  clip: TimelineClip,
  window: SceneContentWindow
): boolean {
  const next = placeCustomClip(
    clip.start,
    clip.duration,
    window,
    customKeepsSourceDuration(clip)
  );
  if (next.duration < CUSTOM_MIN_DURATION) {
    return false;
  }
  if (next.start === clip.start && next.duration === clip.duration) {
    return false;
  }
  clip.start = next.start;
  clip.duration = next.duration;
  return true;
}

export function clampCustomOverlays(
  project: TimelineProject
): TimelineProject {
  const next = cloneTimelineProject(project);
  let changed = false;
  for (const clip of next.clips) {
    if (!isCustomOverlay(clip)) {
      continue;
    }
    const window = sceneWindowForClip(next, clip);
    if (!window) {
      continue;
    }
    if (applyWindowToClip(clip, window)) {
      changed = true;
    }
  }
  return changed ? recomputeTotalDuration(next) : project;
}

function overlayKind(
  trackId: TimelineProjectTrackId,
  file: string
): TimelineClip["kind"] {
  if (trackId === "sfx") {
    return "audio";
  }
  return isVideoFile(file) ? "video" : "image";
}

export function addCustomOverlay(
  project: TimelineProject,
  options: {
    trackId: "meme" | "video" | "sfx";
    file: string;
    commentIndex: number;
    start: number;
    duration?: number;
  }
): TimelineProject {
  const window = sceneWindowForClip(project, {
    commentIndex: options.commentIndex,
    trackId: options.trackId
  });
  if (!window) {
    return project;
  }
  const keepSource = customKeepsSourceDuration({
    origin: "custom",
    trackId: options.trackId,
    file: options.file
  });
  const sourceDuration = roundTime(
    Math.max(
      CUSTOM_MIN_DURATION,
      options.duration ?? DEFAULT_CUSTOM_DURATION
    )
  );
  const placed = placeCustomClip(
    options.start,
    sourceDuration,
    window,
    keepSource
  );
  if (placed.duration < CUSTOM_MIN_DURATION) {
    return project;
  }
  const next = cloneTimelineProject(project);
  let id = `custom-${options.trackId}-${options.commentIndex}-${Math.round(placed.start * 1000)}`;
  let suffix = 1;
  while (next.clips.some((clip) => clip.id === id)) {
    id = `custom-${options.trackId}-${options.commentIndex}-${Math.round(placed.start * 1000)}-${suffix}`;
    suffix += 1;
  }
  next.clips.push({
    id,
    trackId: options.trackId,
    start: placed.start,
    duration: placed.duration,
    trimIn: 0,
    sourceDuration: keepSource ? sourceDuration : placed.duration,
    file: options.file,
    fadeIn: 0,
    fadeOut: 0,
    volume: 1,
    label: clipLabel(options.file),
    kind: overlayKind(options.trackId, options.file),
    commentIndex: options.commentIndex,
    origin: "custom"
  });
  return recomputeTotalDuration(next);
}

export function replaceCustomOverlayFile(
  project: TimelineProject,
  clipId: string,
  file: string,
  duration?: number
): TimelineProject {
  const next = cloneTimelineProject(project);
  const clip = next.clips.find((item) => item.id === clipId);
  if (!clip || !isCustomOverlay(clip)) {
    return project;
  }
  clip.file = file;
  clip.label = clipLabel(file);
  clip.kind = overlayKind(clip.trackId, file);
  if (
    customKeepsSourceDuration(clip) &&
    duration !== undefined &&
    duration >= CUSTOM_MIN_DURATION
  ) {
    const window = sceneWindowForClip(next, clip);
    if (window) {
      const placed = placeCustomClip(clip.start, duration, window, true);
      clip.start = placed.start;
      clip.duration = placed.duration;
      clip.sourceDuration = roundTime(duration);
      clip.trimIn = 0;
    }
  }
  return next;
}

export function preserveCustomOverlays(
  nextClips: TimelineClip[],
  previousClips: TimelineClip[],
  previous: TimelineProject | undefined
): TimelineClip[] {
  const customs = previousClips.filter(isCustomOverlay);
  if (customs.length === 0) {
    return nextClips;
  }
  const existingIds = new Set(nextClips.map((clip) => clip.id));
  const nextProject: TimelineProject = {
    version: 1,
    canvas: { width: 1080, height: 1920, fps: 30 },
    totalDuration: 1,
    clips: nextClips,
    settings: previous?.settings ?? {
      sceneGap: 0.1,
      memeGap: 0.1,
      memeMinDuration: 1,
      memeMaxDuration: 4,
      fadeIn: 0,
      fadeOut: 0.3,
      rippleVoiceTrim: true
    }
  };
  const kept: TimelineClip[] = [];
  for (const custom of customs) {
    if (existingIds.has(custom.id)) {
      continue;
    }
    const newWindow = sceneWindowForClip(nextProject, custom);
    if (!newWindow) {
      continue;
    }
    const oldWindow = previous
      ? sceneWindowForClip(previous, custom)
      : undefined;
    const offset = oldWindow
      ? custom.start - oldWindow.start
      : 0;
    const mapped = {
      ...custom,
      start: roundTime(newWindow.start + offset)
    };
    const clamped = placeCustomClip(
      mapped.start,
      mapped.duration,
      newWindow,
      customKeepsSourceDuration(custom)
    );
    if (clamped.duration < CUSTOM_MIN_DURATION) {
      continue;
    }
    kept.push({
      ...mapped,
      start: clamped.start,
      duration: clamped.duration,
      origin: "custom"
    });
  }
  return [...nextClips, ...kept];
}
