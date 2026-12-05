"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import {
  backgroundPickerMaxStart,
  backgroundWindow,
  clampPickerStart,
  formatPickerTime,
  startAfterDrag,
  startFromStripClick
} from "./background-start-picker";
import {
  getCachedVideoFrame,
  loadVideoDuration,
  loadVideoFilmstrip,
  loadVideoFrameAt
} from "./video-thumbnail";

const FILMSTRIP_FRAMES = 10;
const NUDGE_SECONDS = 0.5;
const FRAME_DELAY_MS = 150;

interface BackgroundStartPickerProps {
  src?: string;
  start: number;
  sourceDuration: number;
  timelineDuration: number;
  disabled?: boolean;
  /** Live change while dragging (preview only). */
  onDraft: (start: number, sourceDuration: number) => void;
  /** Final value: saved, goes into undo history. */
  onCommit: (start: number, sourceDuration: number) => void;
}

/**
 * Shows which part of the background video the timeline uses: a 9:16 frame
 * at the start, and a filmstrip of the whole video with the used part
 * highlighted. The highlight can be dragged, or the strip clicked.
 */
export function BackgroundStartPicker({
  src,
  start,
  sourceDuration: storedSourceDuration,
  timelineDuration,
  disabled,
  onDraft,
  onCommit
}: BackgroundStartPickerProps): React.ReactElement {
  const stripRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    x: number;
    start: number;
    width: number;
    last: number;
  } | null>(null);
  const [liveStart, setLiveStart] = useState(start);
  const [dragging, setDragging] = useState(false);
  const [typed, setTyped] = useState<string>();
  const [filmstrip, setFilmstrip] = useState<Array<string | undefined>>([]);
  const [frame, setFrame] = useState<string | undefined>(() =>
    src ? getCachedVideoFrame(src, start) : undefined
  );

  const [measuredDuration, setMeasuredDuration] = useState<number>();
  // Older projects stored the timeline length as sourceDuration; trust the file.
  const sourceDuration = measuredDuration ?? storedSourceDuration;

  useEffect(() => {
    setMeasuredDuration(undefined);
    if (!src) {
      return;
    }
    let cancelled = false;
    void loadVideoDuration(src).then((value) => {
      if (!cancelled && value) {
        setMeasuredDuration(value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    if (!dragging) {
      setLiveStart(start);
    }
  }, [start, dragging]);

  useEffect(() => {
    if (!src || sourceDuration <= 0) {
      setFilmstrip([]);
      return;
    }
    let cancelled = false;
    void loadVideoFilmstrip(src, sourceDuration, FILMSTRIP_FRAMES).then(
      (frames) => {
        if (!cancelled) {
          setFilmstrip(frames);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [src, sourceDuration]);

  useEffect(() => {
    if (!src) {
      setFrame(undefined);
      return;
    }
    const cached = getCachedVideoFrame(src, liveStart);
    if (cached) {
      setFrame(cached);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void loadVideoFrameAt(src, liveStart).then((next) => {
        if (!cancelled && next) {
          setFrame(next);
        }
      });
    }, dragging ? FRAME_DELAY_MS : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [src, liveStart, dragging]);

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
    onDraft(next, sourceDuration);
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
    const value = Number(typed.replace(",", "."));
    setTyped(undefined);
    if (Number.isFinite(value)) {
      commit(value);
    }
  }

  return (
    <div className="mt-2 border-t border-line pt-2">
      <p className="text-[11px] text-ink-2">Đoạn background được dùng</p>

      <div className="mt-1.5 flex gap-2.5">
        <div className="relative aspect-[9/16] w-16 shrink-0 overflow-hidden rounded-md bg-app">
          {frame ? (
            <img
              src={frame}
              alt="Frame bắt đầu của background"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full animate-pulse bg-elevated" />
          )}
        </div>
        <div className="min-w-0 text-[11px] leading-5 text-ink-2">
          <p>
            Bắt đầu{" "}
            <span className="font-medium text-ink">
              {formatPickerTime(liveStart)}
            </span>
          </p>
          <p>
            Dùng tới{" "}
            <span className="text-ink">{formatPickerTime(used.end)}</span>
          </p>
          <p className="text-ink-3">
            Video dài {ready ? formatPickerTime(sourceDuration) : "…"}
          </p>
          {used.loops ? (
            <p className="text-warning">Video ngắn hơn timeline, sẽ lặp lại.</p>
          ) : null}
        </div>
      </div>

      <div
        ref={stripRef}
        className="relative mt-2 h-12 cursor-pointer select-none overflow-hidden rounded-md bg-app"
        onClick={handleStripClick}
        title="Bấm để chọn đoạn, kéo khung để dời"
      >
        <div className="flex h-full">
          {Array.from({ length: FILMSTRIP_FRAMES }, (_, index) => {
            const image = filmstrip[index];
            return image ? (
              <img
                key={index}
                src={image}
                alt=""
                draggable={false}
                className="h-full min-w-0 flex-1 object-cover"
              />
            ) : (
              <div
                key={index}
                className="h-full min-w-0 flex-1 animate-pulse border-r border-panel bg-elevated"
              />
            );
          })}
        </div>
        {ready ? (
          <>
            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-black/60"
              style={{ width: `${used.leftPercent}%` }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-black/60"
              style={{
                width: `${Math.max(0, 100 - used.leftPercent - used.widthPercent)}%`
              }}
            />
            <div
              role="slider"
              aria-label="Đoạn background"
              aria-valuemin={0}
              aria-valuemax={maxStart}
              aria-valuenow={liveStart}
              className={`absolute inset-y-0 rounded-[4px] border-2 border-accent ${
                disabled ? "" : "cursor-grab active:cursor-grabbing"
              }`}
              style={{
                left: `${used.leftPercent}%`,
                width: `max(${used.widthPercent}%, 6px)`
              }}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={handleWindowPointerDown}
              onPointerMove={handleWindowPointerMove}
              onPointerUp={handleWindowPointerUp}
              onPointerCancel={handleWindowPointerUp}
            />
          </>
        ) : null}
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <Button
          size="sm"
          aria-label="Lùi 0.5 giây"
          disabled={disabled || !ready || liveStart <= 0}
          onClick={() => commit(liveStart - NUDGE_SECONDS)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        <Input
          aria-label="Giây bắt đầu"
          inputMode="decimal"
          className="h-7 flex-1 px-2 py-0.5 text-center text-[12px]"
          disabled={disabled || !ready}
          value={typed ?? liveStart.toFixed(1)}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={commitTyped}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commitTyped();
            } else if (event.key === "Escape") {
              setTyped(undefined);
            }
          }}
        />
        <span className="text-[11px] text-ink-3">giây</span>
        <Button
          size="sm"
          aria-label="Tiến 0.5 giây"
          disabled={disabled || !ready || liveStart >= maxStart}
          onClick={() => commit(liveStart + NUDGE_SECONDS)}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
