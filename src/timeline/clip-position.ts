export const PREVIEW_MOVE_TRACKS = [
  "meme",
  "video",
  "images",
  "title-card"
] as const;

export type PreviewMoveTrackId = (typeof PREVIEW_MOVE_TRACKS)[number];

export const PREVIEW_DRAG_THRESHOLD_PX = 4;

const MOVE_TRACKS = new Set<string>(PREVIEW_MOVE_TRACKS);

export function clampClipAxis(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-1, Math.min(1, value));
}

export function overlayRestLeftPercent(x: number): number {
  return 50 + x * 50;
}

export function overlayRestTopPercent(y: number): number {
  return 50 - y * 50;
}

export function canMoveClipOnPreview(clip: {
  trackId: string;
  kind?: string;
}): boolean {
  return MOVE_TRACKS.has(clip.trackId) && clip.kind !== "audio";
}

export function clipPositionFromPointer(input: {
  originX: number;
  originY: number;
  startClipX: number;
  startClipY: number;
  clientX: number;
  clientY: number;
  stageWidth: number;
  stageHeight: number;
}): { x: number; y: number } {
  const width = input.stageWidth || 1;
  const height = input.stageHeight || 1;
  return {
    x: clampClipAxis(
      input.startClipX + (2 * (input.clientX - input.originX)) / width
    ),
    y: clampClipAxis(
      input.startClipY - (2 * (input.clientY - input.originY)) / height
    )
  };
}

export function previewPointerMoved(
  originX: number,
  originY: number,
  clientX: number,
  clientY: number,
  thresholdPx = PREVIEW_DRAG_THRESHOLD_PX
): boolean {
  const dx = clientX - originX;
  const dy = clientY - originY;
  return dx * dx + dy * dy >= thresholdPx * thresholdPx;
}

export const PREVIEW_RESIZE_TRACKS = ["meme", "video"] as const;

const RESIZE_TRACKS = new Set<string>(PREVIEW_RESIZE_TRACKS);

export const CLIP_SCALE_LIMITS = { min: 0.1, max: 2 } as const;

export function clampClipScale(value: number, fallback = 1): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(CLIP_SCALE_LIMITS.min, Math.min(CLIP_SCALE_LIMITS.max, value));
}

export function canResizeClipOnPreview(clip: {
  trackId: string;
  kind?: string;
}): boolean {
  return RESIZE_TRACKS.has(clip.trackId) && clip.kind !== "audio";
}

/**
 * Corner drag scales symmetrically around the element center, so only
 * `scale` changes and the stored x/y (center) stay put.
 */
export function clipScaleFromCornerDrag(input: {
  startScale: number;
  centerX: number;
  centerY: number;
  originX: number;
  originY: number;
  clientX: number;
  clientY: number;
}): number {
  const startDistance = Math.hypot(
    input.originX - input.centerX,
    input.originY - input.centerY
  );
  if (!(startDistance > 0)) {
    return clampClipScale(input.startScale);
  }
  const distance = Math.hypot(
    input.clientX - input.centerX,
    input.clientY - input.centerY
  );
  const next = input.startScale * (distance / startDistance);
  return Math.round(clampClipScale(next, input.startScale) * 1000) / 1000;
}
