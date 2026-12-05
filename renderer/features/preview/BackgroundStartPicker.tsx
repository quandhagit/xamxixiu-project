"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { cn } from "../ui/cn";
import {
  backgroundPickerMaxStart,
  backgroundWindow,
  clampPickerStart,
  formatPickerTime,
  parsePickerTime,
  startAfterDrag,
  startFromStripClick
} from "./background-start-picker";
import { projectMediaSrc } from "./asset-media";

const FILMSTRIP_FRAMES = 10;
/** Step of the −/+ buttons; Shift steps by NUDGE_LARGE_SECONDS. */
const NUDGE_SECONDS = 0.5;
const NUDGE_LARGE_SECONDS = 5;
/** Arrow keys in the time field; Shift for the larger step. */
const KEY_STEP_SECONDS = 0.1;

interface Filmstrip {
  image: string;
  duration: number;
}

/** Filmstrips already made this session, per project file. */
const filmstripCache = new Map<string, Filmstrip>();
const filmstripRequests = new Map<string, Promise<Filmstrip | undefined>>();

function loadFilmstrip(
  projectId: string,
  file: string
): Promise<Filmstrip | undefined> {
  const key = `${projectId}|${file}`;
  const cached = filmstripCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }
  const pending = filmstripRequests.get(key);
  if (pending) {
    return pending;
  }
  if (typeof window.xamxixiu?.getBackgroundFilmstrip !== "function") {
    return Promise.resolve(undefined);
  }
  const request = window.xamxixiu
    .getBackgroundFilmstrip(projectId, file, FILMSTRIP_FRAMES)
    .then((result) => {
      const strip = { image: result.image, duration: result.duration };
      filmstripCache.set(key, strip);
      return strip;
    })
    .catch(() => undefined)
    .finally(() => {
      filmstripRequests.delete(key);
    });
  filmstripRequests.set(key, request);
  return request;
}

interface BackgroundStartPickerProps {
  projectId: string;
  /** Timeline path of the background video (clip.file). */
  file: string;
  start: number;
  sourceDuration: number;
  timelineDuration: number;
  disabled?: boolean;
  /** Final value: saved, goes into undo history. */
  onCommit: (start: number, sourceDuration: number) => void;
}

/**
 * Shows which part of the background video the timeline uses: a live 9:16
 * frame at the start, and a filmstrip of the whole video with the used part
 * highlighted. The highlight can be dragged, or the strip clicked.
 *
 * Kept cheap on purpose: the frame is one streamed <video> that only seeks,
 * the filmstrip is a single JPEG made by FFmpeg in the main process, and
 * dragging only touches local state; the timeline is saved on release.
 */
export function BackgroundStartPicker({
  projectId,
  file,
  start,
  sourceDuration: storedSourceDuration,
  timelineDuration,
  disabled,
  onCommit
}: BackgroundStartPickerProps): React.ReactElement {
  const stripRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const seekRef = useRef<{ busy: boolean; pending: number | null }>({
    busy: false,
    pending: null
  });
  const dragRef = useRef<{
    x: number;
    start: number;
    width: number;
    last: number;
  } | null>(null);
  const [liveStart, setLiveStart] = useState(start);
  const [dragging, setDragging] = useState(false);
  const [typed, setTyped] = useState<string>();
  const [filmstrip, setFilmstrip] = useState<Filmstrip | undefined>(() =>
    filmstripCache.get(`${projectId}|${file}`)
  );
  const [videoDuration, setVideoDuration] = useState<number>();
  const [frameReady, setFrameReady] = useState(false);
  const src = projectMediaSrc(projectId, file);

  // Older projects stored the timeline length as sourceDuration; trust the file.
  const sourceDuration =
    filmstrip?.duration ?? videoDuration ?? storedSourceDuration;

  useEffect(() => {
    let cancelled = false;
    setFilmstrip(filmstripCache.get(`${projectId}|${file}`));
    void loadFilmstrip(projectId, file).then((strip) => {
      if (!cancelled && strip) {
        setFilmstrip(strip);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, file]);

  useEffect(() => {
    if (!dragging) {
      setLiveStart(start);
    }
  }, [start, dragging]);

  // Seek the small preview. While a seek is running only the latest target
  // is kept, so fast drags never queue up dozens of decodes.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_METADATA) {
      return;
    }
    const state = seekRef.current;
    if (state.busy) {
      state.pending = liveStart;
      return;
    }
    seekVideo(video, liveStart, dragging);
  }, [liveStart, dragging]);

  function seekVideo(
    video: HTMLVideoElement,
    time: number,
    fast: boolean
  ): void {
    const state = seekRef.current;
    if (Math.abs(video.currentTime - time) < 0.01) {
      return;
    }
    state.busy = true;
    state.pending = null;
    if (fast && typeof video.fastSeek === "function") {
      video.fastSeek(time);
    } else {
      video.currentTime = time;
    }
  }

  function handleSeeked(): void {
    const video = videoRef.current;
    const state = seekRef.current;
    state.busy = false;
    setFrameReady(true);
    if (video && state.pending !== null) {
      const target = state.pending;
      state.pending = null;
      seekVideo(video, target, Boolean(dragRef.current));
    } else if (video && !dragRef.current) {
      // Land exactly on the chosen second once the drag is over.
      if (Math.abs(video.currentTime - liveStart) > 0.05) {
        seekVideo(video, liveStart, false);
      }
    }
  }

  function handleLoadedMetadata(): void {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setVideoDuration(video.duration);
    }
    seekRef.current = { busy: false, pending: null };
    if (liveStart > 0) {
      seekVideo(video, liveStart, false);
    } else {
      setFrameReady(true);
    }
  }

  const maxStart = backgroundPickerMaxStart(sourceDuration, timelineDuration);
  const used = backgroundWindow(liveStart, sourceDuration, timelineDuration);
  const ready = sourceDuration > 0;

  function clamp(value: number): number {
    return Math.round(
      clampPickerStart(value, sourceDuration, timelineDuration) * 100
    ) / 100;
  }

  function commit(value: number): void {
    const next = clamp(value);
    setLiveStart(next);
    onCommit(next, sourceDuration);
  }

  function handleWindowPointerDown(
    event: React.PointerEvent<HTMLDivElement>
  ): void {
    if (disabled || !ready) {
      return;
    }
    event.stopPropagation();
    const width = stripRef.current?.getBoundingClientRect().width ?? 0;
    if (width <= 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      x: event.clientX,
      start: liveStart,
      width,
      last: liveStart
    };
    setDragging(true);
  }

  function handleWindowPointerMove(
    event: React.PointerEvent<HTMLDivElement>
  ): void {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const next = clamp(
      startAfterDrag(
        drag.start,
        (event.clientX - drag.x) / drag.width,
        sourceDuration,
        timelineDuration
      )
    );
    drag.last = next;
    setLiveStart(next);
  }

  function handleWindowPointerUp(
    event: React.PointerEvent<HTMLDivElement>
  ): void {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    dragRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
    commit(drag.last);
  }

  function handleStripClick(event: React.MouseEvent<HTMLDivElement>): void {
    if (disabled || !ready) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    commit(
      startFromStripClick(
        (event.clientX - rect.left) / rect.width,
        sourceDuration,
        timelineDuration
      )
    );
  }

  function commitTyped(): void {
    if (typed === undefined) {
      return;
    }
    const value = parsePickerTime(typed);
    setTyped(undefined);
    if (value !== undefined) {
      commit(value);
    }
  }

  function nudge(direction: 1 | -1, large: boolean): void {
    commit(liveStart + direction * (large ? NUDGE_LARGE_SECONDS : NUDGE_SECONDS));
  }

  const controlsDisabled = disabled || !ready;
  const typedInvalid =
    typed !== undefined && typed.trim() !== "" && parsePickerTime(typed) === undefined;

  return (
    <div className="mt-2 border-t border-line pt-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium text-ink-2">Đoạn background</p>
        <button
          type="button"
          className="flex items-center gap-1 rounded px-1 text-[11px] text-ink-3 transition-colors hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          disabled={controlsDisabled || liveStart <= 0}
          onClick={() => commit(0)}
          title="Bắt đầu từ đầu video"
        >
          <RotateCcw className="h-3 w-3" />
          Về 0:00
        </button>
      </div>

      <div className="mt-2 flex gap-3">
        <div className="relative aspect-[9/16] w-[68px] shrink-0 overflow-hidden rounded-md bg-app ring-1 ring-line">
          <video
            ref={videoRef}
            src={src}
            muted
            playsInline
            preload="auto"
            aria-label="Frame bắt đầu của background"
            className="h-full w-full object-cover"
            onLoadedMetadata={handleLoadedMetadata}
            onSeeked={handleSeeked}
          />
          {frameReady ? null : (
            <div className="absolute inset-0 animate-pulse bg-elevated" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <p className="text-[10px] uppercase tracking-wide text-ink-3">
            Bắt đầu
          </p>
          <p className="text-[20px] font-semibold leading-6 tabular-nums text-ink">
            {formatPickerTime(liveStart)}
          </p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 text-[11px] leading-[18px]">
            <dt className="text-ink-3">Dùng tới</dt>
            <dd className="text-right tabular-nums text-ink-2">
              {formatPickerTime(used.end)}
            </dd>
            <dt className="text-ink-3">Video dài</dt>
            <dd className="text-right tabular-nums text-ink-2">
              {ready ? formatPickerTime(sourceDuration) : "…"}
            </dd>
          </dl>
        </div>
      </div>

      {used.loops ? (
        <p className="mt-2 rounded-md bg-warning/10 px-2 py-1 text-[11px] text-warning">
          Video ngắn hơn timeline nên sẽ lặp lại.
        </p>
      ) : null}

      <div
        ref={stripRef}
        className={cn(
          "relative mt-2.5 h-11 select-none overflow-hidden rounded-md bg-app ring-1 ring-line",
          controlsDisabled ? "" : "cursor-pointer"
        )}
        onClick={handleStripClick}
        title="Bấm để chọn đoạn, kéo khung để dời"
      >
        {filmstrip ? (
          <img
            src={filmstrip.image}
            alt=""
            draggable={false}
            className="h-full w-full object-fill"
          />
        ) : (
          <div className="h-full w-full animate-pulse bg-elevated" />
        )}
        {ready ? (
          <>
            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-black/65"
              style={{ width: `${used.leftPercent}%` }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-black/65"
              style={{
                width: `${Math.max(0, 100 - used.leftPercent - used.widthPercent)}%`
              }}
            />
            <div
              role="slider"
              tabIndex={controlsDisabled ? -1 : 0}
              aria-label="Đoạn background"
              aria-valuemin={0}
              aria-valuemax={maxStart}
              aria-valuenow={liveStart}
              aria-valuetext={formatPickerTime(liveStart)}
              className={cn(
                "absolute inset-y-0 rounded-[5px] border-2 border-accent shadow-[0_0_0_1px_rgba(0,0,0,0.5)] outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                dragging ? "bg-accent/10" : "",
                controlsDisabled ? "" : "cursor-grab active:cursor-grabbing"
              )}
              style={{
                left: `${used.leftPercent}%`,
                width: `max(${used.widthPercent}%, 8px)`
              }}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (controlsDisabled) {
                  return;
                }
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  nudge(event.key === "ArrowRight" ? 1 : -1, event.shiftKey);
                }
              }}
              onPointerDown={handleWindowPointerDown}
              onPointerMove={handleWindowPointerMove}
              onPointerUp={handleWindowPointerUp}
              onPointerCancel={handleWindowPointerUp}
            >
              <span className="absolute inset-y-2 left-0.5 w-[3px] rounded-full bg-accent" />
              <span className="absolute inset-y-2 right-0.5 w-[3px] rounded-full bg-accent" />
            </div>
          </>
        ) : null}
      </div>
      <div className="mt-1 flex justify-between text-[10px] tabular-nums text-ink-3">
        <span>0:00</span>
        <span>{ready ? formatPickerTime(sourceDuration) : ""}</span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-ink-3">Chỉnh chính xác</span>
        <div
          className={cn(
            "flex h-8 items-stretch overflow-hidden rounded-md border bg-app transition-colors focus-within:border-accent",
            typedInvalid ? "border-danger" : "border-line",
            controlsDisabled ? "opacity-40" : ""
          )}
        >
          <button
            type="button"
            aria-label="Lùi 0.5 giây (Shift: 5 giây)"
            title="Lùi 0.5s · Shift: 5s"
            className="flex w-8 items-center justify-center text-ink-2 transition-colors hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
            disabled={controlsDisabled || liveStart <= 0}
            onClick={(event) => nudge(-1, event.shiftKey)}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            aria-label="Thời điểm bắt đầu (phút:giây)"
            inputMode="decimal"
            spellCheck={false}
            className="w-[72px] border-x border-line bg-transparent text-center text-[13px] font-medium tabular-nums text-ink outline-none disabled:cursor-not-allowed"
            disabled={controlsDisabled}
            value={typed ?? formatPickerTime(liveStart)}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setTyped(event.target.value)}
            onBlur={commitTyped}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                setTyped(undefined);
                event.currentTarget.blur();
              } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                setTyped(undefined);
                const step = event.shiftKey ? 1 : KEY_STEP_SECONDS;
                commit(liveStart + (event.key === "ArrowUp" ? step : -step));
              }
            }}
          />
          <button
            type="button"
            aria-label="Tiến 0.5 giây (Shift: 5 giây)"
            title="Tiến 0.5s · Shift: 5s"
            className="flex w-8 items-center justify-center text-ink-2 transition-colors hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
            disabled={controlsDisabled || liveStart >= maxStart}
            onClick={(event) => nudge(1, event.shiftKey)}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
