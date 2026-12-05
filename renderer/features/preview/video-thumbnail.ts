import { assetMediaSrc } from "./asset-media";

const thumbnailCache = new Map<string, string>();
const inflight = new Map<string, Promise<string | undefined>>();
const MAX_CAPTURES = 2;
const CAPTURE_TIMEOUT_MS = 8000;
let activeCaptures = 0;
const waiting: Array<() => void> = [];

async function withCaptureSlot<T>(
  task: () => Promise<T>
): Promise<T> {
  if (activeCaptures >= MAX_CAPTURES) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  activeCaptures += 1;
  try {
    return await task();
  } finally {
    activeCaptures -= 1;
    waiting.shift()?.();
  }
}

function captureFrame(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    let settled = false;

    const finish = (error?: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeout);
      video.removeEventListener("loadeddata", tryGrab);
      video.removeEventListener("canplay", tryGrab);
      video.removeEventListener("seeked", tryGrab);
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (error) {
        reject(error);
        return;
      }
    };

    const grab = (): void => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) {
        return;
      }
      const scale = Math.min(1, 320 / width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        finish(new Error("Canvas unavailable"));
        return;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        finish();
        resolve(dataUrl);
      } catch (reason) {
        finish(
          reason instanceof Error
            ? reason
            : new Error("Could not export thumbnail")
        );
      }
    };

    const tryGrab = (): void => {
      if (!settled) {
        grab();
      }
    };

    const timeout = window.setTimeout(() => {
      finish(new Error("Thumbnail capture timed out"));
    }, CAPTURE_TIMEOUT_MS);

    video.addEventListener("error", () => {
      finish(new Error("Could not load video"));
    }, { once: true });
    video.addEventListener("loadeddata", tryGrab);
    video.addEventListener("canplay", tryGrab);
    video.addEventListener("seeked", tryGrab);
    video.src = src;
  });
}

export function getCachedVideoThumbnail(
  assetId: string
): string | undefined {
  return thumbnailCache.get(assetId);
}

export function loadVideoThumbnail(
  assetId: string
): Promise<string | undefined> {
  const cached = thumbnailCache.get(assetId);
  if (cached) {
    return Promise.resolve(cached);
  }
  const pending = inflight.get(assetId);
  if (pending) {
    return pending;
  }
  const request = withCaptureSlot(async () => {
    const existing = thumbnailCache.get(assetId);
    if (existing) {
      return existing;
    }
    const dataUrl = await captureFrame(assetMediaSrc(assetId));
    thumbnailCache.set(assetId, dataUrl);
    return dataUrl;
  }).catch(() => undefined).finally(() => {
    inflight.delete(assetId);
  });
  inflight.set(assetId, request);
  return request;
}

const FRAME_CAPTURE_TIMEOUT_MS = 15000;
const frameCache = new Map<string, string>();
const frameInflight = new Map<string, Promise<string | undefined>>();

/** Cache key for a frame; times snap to 0.25s so nearby requests share one capture. */
export function videoFrameKey(src: string, time: number): string {
  const snapped = Math.max(0, Math.round(time * 4) / 4);
  return `${src}@${snapped.toFixed(2)}`;
}

/**
 * Seeks one hidden video element through `times` and returns one JPEG data
 * URL per time (undefined when a frame could not be drawn).
 */
function captureFramesAt(
  src: string,
  times: number[],
  maxWidth: number
): Promise<Array<string | undefined>> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    const results: Array<string | undefined> = times.map(() => undefined);
    let index = 0;
    let settled = false;

    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeout);
      video.removeEventListener("seeked", onSeeked);
      video.pause();
      video.removeAttribute("src");
      video.load();
      resolve(results);
    };

    const draw = (): string | undefined => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) {
        return undefined;
      }
      const scale = Math.min(1, maxWidth / width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        return undefined;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        return canvas.toDataURL("image/jpeg", 0.7);
      } catch {
        return undefined;
      }
    };

    const seekNext = (): void => {
      if (index >= times.length) {
        finish();
        return;
      }
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const target = Math.max(
        0,
        Math.min(times[index] ?? 0, Math.max(duration - 0.05, 0))
      );
      // Nudge off 0 so `seeked` always fires, even on a fresh element.
      video.currentTime = target > 0 ? target : 0.001;
    };

    function onSeeked(): void {
      results[index] = draw();
      index += 1;
      seekNext();
    }

    const timeout = window.setTimeout(finish, FRAME_CAPTURE_TIMEOUT_MS);
    video.addEventListener("error", finish, { once: true });
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("loadedmetadata", seekNext, { once: true });
    video.src = src;
  });
}

/** One frame of `src` at `time` seconds, cached. */
export function loadVideoFrameAt(
  src: string,
  time: number,
  maxWidth = 360
): Promise<string | undefined> {
  const key = videoFrameKey(src, time);
  const cached = frameCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }
  const pending = frameInflight.get(key);
  if (pending) {
    return pending;
  }
  const request = withCaptureSlot(async () => {
    const [frame] = await captureFramesAt(src, [time], maxWidth);
    if (frame) {
      frameCache.set(key, frame);
    }
    return frame;
  }).catch(() => undefined).finally(() => {
    frameInflight.delete(key);
  });
  frameInflight.set(key, request);
  return request;
}

export function getCachedVideoFrame(
  src: string,
  time: number
): string | undefined {
  return frameCache.get(videoFrameKey(src, time));
}

/** Times (seconds) at the middle of `count` equal slices of the video. */
export function filmstripTimes(duration: number, count: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0 || count <= 0) {
    return [];
  }
  const slice = duration / count;
  return Array.from({ length: count }, (_, i) => slice * (i + 0.5));
}

const filmstripCache = new Map<string, Array<string | undefined>>();

/** `count` evenly spaced frames across the whole video, cached per source. */
export function loadVideoFilmstrip(
  src: string,
  duration: number,
  count: number
): Promise<Array<string | undefined>> {
  const key = `${src}#${duration.toFixed(2)}#${count}`;
  const cached = filmstripCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }
  return withCaptureSlot(() =>
    captureFramesAt(src, filmstripTimes(duration, count), 160)
  ).then((frames) => {
    if (frames.some(Boolean)) {
      filmstripCache.set(key, frames);
    }
    return frames;
  });
}

const durationCache = new Map<string, number>();

/** Length of a video in seconds, read from its metadata (cached). */
export function loadVideoDuration(src: string): Promise<number | undefined> {
  const cached = durationCache.get(src);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const done = (value?: number): void => {
      window.clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      if (value !== undefined) {
        durationCache.set(src, value);
      }
      resolve(value);
    };
    const timer = window.setTimeout(() => done(), CAPTURE_TIMEOUT_MS);
    video.addEventListener("loadedmetadata", () => {
      done(
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : undefined
      );
    }, { once: true });
    video.addEventListener("error", () => done(), { once: true });
    video.src = src;
  });
}
