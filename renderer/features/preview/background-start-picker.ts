import { maxBackgroundStart } from "../../../src/timeline/background-start";

export interface BackgroundWindow {
  /** Left edge of the used part, 0–100 (% of the whole video). */
  leftPercent: number;
  /** Width of the used part, 0–100. */
  widthPercent: number;
  /** Second where the used part ends (capped at the video end). */
  end: number;
  /** True when the timeline is longer than what is left, so the video loops. */
  loops: boolean;
}

/**
 * Latest start the picker offers. A video longer than the timeline stops
 * where the used part would reach its end, so nothing loops; a shorter one
 * may start anywhere and loops.
 */
export function backgroundPickerMaxStart(
  sourceDuration: number,
  timelineDuration: number
): number {
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
    return 0;
  }
  if (sourceDuration > timelineDuration) {
    return Math.max(0, sourceDuration - timelineDuration);
  }
  return maxBackgroundStart(sourceDuration);
}

export function clampPickerStart(
  start: number,
  sourceDuration: number,
  timelineDuration: number
): number {
  if (!Number.isFinite(start) || start <= 0) {
    return 0;
  }
  return Math.min(start, backgroundPickerMaxStart(sourceDuration, timelineDuration));
}

export function backgroundWindow(
  start: number,
  sourceDuration: number,
  timelineDuration: number
): BackgroundWindow {
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
    return { leftPercent: 0, widthPercent: 100, end: 0, loops: false };
  }
  const safeStart = Math.max(0, Math.min(start, sourceDuration));
  const wanted = safeStart + Math.max(0, timelineDuration);
  const end = Math.min(wanted, sourceDuration);
  return {
    leftPercent: (safeStart / sourceDuration) * 100,
    widthPercent: ((end - safeStart) / sourceDuration) * 100,
    end,
    loops: wanted > sourceDuration + 0.01
  };
}

/** Start after the highlighted window was dragged by `deltaRatio` of the strip width. */
export function startAfterDrag(
  startAtGrab: number,
  deltaRatio: number,
  sourceDuration: number,
  timelineDuration: number
): number {
  return clampPickerStart(
    startAtGrab + deltaRatio * sourceDuration,
    sourceDuration,
    timelineDuration
  );
}

/** Start for a click at `ratio` (0–1) of the strip: the window is centred on it. */
export function startFromStripClick(
  ratio: number,
  sourceDuration: number,
  timelineDuration: number
): number {
  const clicked = Math.max(0, Math.min(1, ratio)) * sourceDuration;
  const half = Math.min(timelineDuration, sourceDuration) / 2;
  return clampPickerStart(clicked - half, sourceDuration, timelineDuration);
}

/** 72.4 → "1:12.4" */
export function formatPickerTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const tenths = Math.round(safe * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths - minutes * 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

/**
 * Reads what the user typed in the time field: "1:12.4", "72.4" or "72,4".
 * Returns undefined when it is not a time.
 */
export function parsePickerTime(text: string): number | undefined {
  const value = text.trim().replace(",", ".");
  if (!value) {
    return undefined;
  }
  const match = /^(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)$/.exec(value);
  if (!match) {
    return undefined;
  }
  const minutes = match[1] ? Number(match[1]) : 0;
  const seconds = Number(match[2]);
  if (match[1] && seconds >= 60) {
    return undefined;
  }
  const total = minutes * 60 + seconds;
  return Number.isFinite(total) ? total : undefined;
}
