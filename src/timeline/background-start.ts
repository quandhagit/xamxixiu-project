/** Smallest tail kept after the start so the video never begins on its last frame. */
export const BACKGROUND_END_MARGIN = 0.05;

export function randomBackgroundStart(
  sourceDuration: number,
  timelineDuration: number
): number {
  if (!Number.isFinite(sourceDuration) || sourceDuration <= BACKGROUND_END_MARGIN) {
    return 0;
  }
  const maxStart = sourceDuration > timelineDuration + BACKGROUND_END_MARGIN
    ? sourceDuration - timelineDuration
    : Math.max(sourceDuration - BACKGROUND_END_MARGIN, 0);
  return Math.random() * maxStart;
}

/** Latest start the user may pick inside a background of this length. */
export function maxBackgroundStart(sourceDuration: number): number {
  if (!Number.isFinite(sourceDuration) || sourceDuration <= BACKGROUND_END_MARGIN) {
    return 0;
  }
  return sourceDuration - BACKGROUND_END_MARGIN;
}

export function clampBackgroundStart(
  start: number,
  sourceDuration: number
): number {
  if (!Number.isFinite(start) || start <= 0) {
    return 0;
  }
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
    return start;
  }
  return Math.min(start, maxBackgroundStart(sourceDuration));
}

/**
 * A saved start always wins, so rebuilding the timeline never moves the
 * background. Only a background without a saved start gets a new one.
 */
export function resolveBackgroundStart({
  saved,
  sourceDuration,
  totalDuration,
  random
}: {
  saved: number | null | undefined;
  sourceDuration: number;
  totalDuration: number;
  random: boolean;
}): number {
  if (typeof saved === "number" && Number.isFinite(saved)) {
    return clampBackgroundStart(saved, sourceDuration);
  }
  return random ? randomBackgroundStart(sourceDuration, totalDuration) : 0;
}
