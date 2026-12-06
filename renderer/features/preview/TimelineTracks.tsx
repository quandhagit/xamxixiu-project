"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  AudioLines,
  Film,
  Image,
  Images,
  Mic,
  Music2,
  Smile,
  Type,
  Volume2
} from "lucide-react";
import type { TimelineProject } from "../../../src/timeline/project";
import {
  ASSET_DRAG_MIME,
  hasDraggedAsset
} from "../assets/project-asset-import";
import type { VideoTimeline } from "../../../src/types";
import {
  commentIndexForWindow,
  customKeepsSourceDuration,
  isCustomOverlayTrack,
  placeCustomClip,
  sceneWindowAt,
  sceneWindowForClip
} from "../../../src/timeline/custom-overlay";
import {
  TRACK_COLORS,
  TRACK_PIPS,
  TRACK_TITLE_COLORS,
  trackFocusTintClass,
  TIMELINE_SELECTION_KEEP_SELECTOR,
  activeSceneBandId,
  canMoveClipOnTimeline,
  isAudioTrack,
  clipBarWidth,
  clipCanRemove,
  clipPointerIntent,
  getProjectTracks,
  getSceneBands,
  getTimelineSceneBands,
  getTimelineTracks,
  trackLaneHeight,
  type SceneBand,
  type TrackId,
  type TimelineTrackClip
} from "./timeline-tracks";
import {
  sampleWaveformPeaks,
  waveformBarCount,
  waveformBarHeightPercent
} from "./waveform";
import type { PreviewClockListener } from "./use-timeline-preview";

const LABEL_WIDTH = 108;
const RULER_HEIGHT = 32;
const SCENE_HEADER_HEIGHT = 20;

const TRACK_ICONS: Record<TrackId, typeof Image> = {
  background: Image,
  "title-card": Type,
  images: Images,
  meme: Smile,
  video: Film,
  watermark: Type,
  voice: Mic,
  sfx: Volume2,
  beep: AudioLines,
  music: Music2
};
const FRAME = 1 / 30;
const SNAP_PIXELS = 8;
const MIN_DURATION = 0.05;

interface TimelineTracksProps {
  timeline: VideoTimeline;
  timelineProject?: TimelineProject;
  previewTime: number;
  previewTimeRef?: React.RefObject<number>;
  subscribePreview?: (listener: PreviewClockListener) => () => void;
  disabled?: boolean;
  pixelsPerSecond?: number;
  selectedClipId?: string;
  waveformPeaks?: Record<string, number[]>;
  onSeek: (time: number) => void;
  onRemoveClip: (clip: TimelineTrackClip) => void;
  onMoveClip?: (clipId: string, start: number) => void;
  onTrimClip?: (clipId: string, edge: "in" | "out", time: number) => void;
  onSelectClip?: (clipId: string | undefined) => void;
  onAddCustom?: (next: {
    trackId: "meme" | "video" | "sfx";
    time: number;
    commentIndex: number;
  }) => void;
  onAddBeep?: (time: number) => void;
  /** A project asset dragged from the assets panel onto a lane. */
  onDropAsset?: (next: {
    assetId: string;
    time: number;
    commentIndex: number;
  }) => void;
  onClearCustom?: () => void;
  customPending?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  framed?: boolean;
}

interface DragState {
  clipId: string;
  mode: "move" | "in" | "out";
  pointerId: number;
  originX: number;
  originStart: number;
  originDuration: number;
  liveStart: number;
  liveDuration: number;
  lastX: number;
  snapTimes: number[];
  element: HTMLElement;
  windowStart?: number;
  windowEnd?: number;
  keepSourceDuration?: boolean;
}

interface ClipContextMenu {
  clip: TimelineTrackClip;
  x: number;
  y: number;
}

function formatTime(time: number): string {
  const minutes = Math.floor(time / 60);
  const seconds = time - minutes * 60;
  return `${minutes}:${seconds.toFixed(1).padStart(4, "0")}`;
}

function clipStyle(
  clip: TimelineTrackClip,
  pixelsPerSecond: number,
  laneHeight: number
): CSSProperties {
  return {
    left: clip.start * pixelsPerSecond,
    width: clipBarWidth(clip.duration, pixelsPerSecond),
    top: 0,
    height: laneHeight
  };
}

function sceneBandStyle(
  band: SceneBand,
  pixelsPerSecond: number
): CSSProperties {
  return {
    left: band.start * pixelsPerSecond,
    width: Math.max((band.end - band.start) * pixelsPerSecond, 2)
  };
}

function sceneBandHeaderClass(index: number, active: boolean): string {
  if (active) {
    return "text-sky-200";
  }
  return index % 2 === 0 ? "text-teal-200/90" : "text-violet-200/90";
}

function sceneBandColumnClass(index: number, active: boolean): string {
  if (active) {
    return "border-l border-sky-300/80 bg-sky-400/18";
  }
  return index % 2 === 0
    ? "border-l border-teal-400/30 bg-teal-500/[0.10]"
    : "border-l border-violet-400/30 bg-violet-500/[0.10]";
}

function snapTime(
  time: number,
  snapTimes: number[],
  pixelsPerSecond: number
): number {
  const threshold = SNAP_PIXELS / pixelsPerSecond;
  let snapped = Math.round(time / FRAME) * FRAME;
  let best = threshold;
  for (const edge of snapTimes) {
    const distance = Math.abs(snapped - edge);
    if (distance < best) {
      best = distance;
      snapped = edge;
    }
  }
  return Math.max(0, snapped);
}

function paintClip(
  element: HTMLElement,
  start: number,
  duration: number,
  originStart: number,
  pixelsPerSecond: number,
  mode: DragState["mode"]
): void {
  if (mode === "move") {
    const dx = (start - originStart) * pixelsPerSecond;
    element.style.transform = `translate3d(${dx}px,0,0)`;
    return;
  }
  element.style.transform = "none";
  element.style.left = `${start * pixelsPerSecond}px`;
  element.style.width = `${Math.max(duration * pixelsPerSecond, 18)}px`;
}

function TimelineTracksComponent({
  timeline,
  timelineProject,
  previewTime,
  previewTimeRef,
  subscribePreview,
  disabled,
  pixelsPerSecond = 64,
  selectedClipId,
  waveformPeaks,
  onSeek,
  onRemoveClip,
  onMoveClip,
  onTrimClip,
  onSelectClip,
  onAddCustom,
  onDropAsset,
  onAddBeep,
  onClearCustom,
  customPending = false,
  onDragStart,
  onDragEnd,
  framed = true
}: TimelineTracksProps): React.ReactElement {
  const tracks = useMemo(
    () =>
      timelineProject
        ? getProjectTracks(timelineProject)
        : getTimelineTracks(timeline),
    [timeline, timelineProject]
  );
  const sceneBands = useMemo(
    () =>
      timelineProject
        ? getSceneBands(timelineProject)
        : getTimelineSceneBands(timeline),
    [timeline, timelineProject]
  );
  const [pinnedBandId, setPinnedBandId] = useState<string>();
  const [focusedTrackId, setFocusedTrackId] = useState<TrackId>();
  const selectedClip = useMemo(() => {
    if (!selectedClipId) {
      return undefined;
    }
    for (const track of tracks) {
      const clip = track.clips.find((item) => item.id === selectedClipId);
      if (clip) {
        return clip;
      }
    }
    return undefined;
  }, [tracks, selectedClipId]);
  const activeBandId = selectedClip
    ? activeSceneBandId(
        sceneBands,
        selectedClip.start + Math.min(0.05, selectedClip.duration / 2)
      )
    : pinnedBandId;
  const canvasRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const frame = useRef(0);
  const moved = useRef(false);
  const [menu, setMenu] = useState<ClipContextMenu>();
  const [assetDropHint, setAssetDropHint] = useState<{
    trackId: string;
    time: number;
    valid: boolean;
  }>();
  const menuRef = useRef<HTMLDivElement>(null);
  const ppsRef = useRef(pixelsPerSecond);
  const callbacksRef = useRef({
    onMoveClip,
    onTrimClip,
    onDragStart,
    onDragEnd,
    onSeek,
    onSelectClip,
    onClearCustom
  });
  ppsRef.current = pixelsPerSecond;
  callbacksRef.current = {
    onMoveClip,
    onTrimClip,
    onDragStart,
    onDragEnd,
    onSeek,
    onSelectClip,
    onClearCustom
  };

  useEffect(() => {
    if (!menu) {
      return;
    }
    function closeMenu(): void {
      setMenu(undefined);
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        closeMenu();
      }
    }
    function onPointer(event: PointerEvent): void {
      const node = menuRef.current;
      if (node && event.target instanceof Node && node.contains(event.target)) {
        return;
      }
      closeMenu();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [menu]);

  useEffect(() => {
    if (selectedClipId) {
      setFocusedTrackId(undefined);
    }
  }, [selectedClipId]);

  useEffect(() => {
    if (!selectedClipId && !pinnedBandId && !customPending && !focusedTrackId) {
      return;
    }
    function onPointerDown(event: PointerEvent): void {
      if (!(event.target instanceof Element)) {
        return;
      }
      if (event.target.closest(TIMELINE_SELECTION_KEEP_SELECTOR)) {
        return;
      }
      setPinnedBandId(undefined);
      setFocusedTrackId(undefined);
      callbacksRef.current.onSelectClip?.(undefined);
      callbacksRef.current.onClearCustom?.();
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [selectedClipId, pinnedBandId, customPending, focusedTrackId]);

  const duration = Math.max(
    timelineProject?.totalDuration ?? timeline.totalDuration,
    1
  );
  const canvasWidth = Math.max(duration * pixelsPerSecond, 640);
  const tracksHeight = tracks.reduce(
    (sum, track) => sum + trackLaneHeight(track.id),
    0
  );
  const ticks = useMemo(() => {
    const major: number[] = [];
    const minor: number[] = [];
    const step = duration > 40 ? 5 : duration > 16 ? 2 : 1;
    const minorStep = step / 2;
    for (let time = 0; time <= duration + 0.001; time += minorStep) {
      const value = Number(time.toFixed(2));
      if (Math.abs(value % step) < 0.001) {
        major.push(value);
      } else {
        minor.push(value);
      }
    }
    return { major, minor };
  }, [duration]);

  const playheadTime = previewTimeRef?.current ?? previewTime;

  useEffect(() => {
    if (!subscribePreview) {
      return;
    }
    return subscribePreview((time) => {
      const node = playheadRef.current;
      if (!node) {
        return;
      }
      node.style.left = `${time * ppsRef.current}px`;
    });
  }, [subscribePreview]);

  function clearFocus(): void {
    setPinnedBandId(undefined);
    setFocusedTrackId(undefined);
    onSelectClip?.(undefined);
    onClearCustom?.();
  }

  function focusEmptyLane(trackId: TrackId): void {
    setPinnedBandId(undefined);
    setFocusedTrackId(trackId);
    onSelectClip?.(undefined);
  }

  function timeFromEvent(event: React.MouseEvent<HTMLElement>): number {
    const canvas = canvasRef.current;
    if (!canvas) {
      return 0;
    }
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    return Math.max(0, Math.min(duration, x / pixelsPerSecond));
  }

  function snapTimesFor(clipId: string): number[] {
    const edges: number[] = [0];
    for (const track of tracks) {
      for (const clip of track.clips) {
        if (clip.id === clipId) {
          continue;
        }
        edges.push(clip.start, clip.start + clip.duration);
      }
    }
    return edges;
  }

  function liveFromPointer(clientX: number, current: DragState): void {
    const pps = ppsRef.current;
    const delta = (clientX - current.originX) / pps;
    if (current.mode === "move") {
      current.liveStart = snapTime(
        current.originStart + delta,
        current.snapTimes,
        pps
      );
      current.liveDuration = current.originDuration;
    } else if (current.mode === "in") {
      const end = current.originStart + current.originDuration;
      const start = snapTime(
        Math.min(current.originStart + delta, end - MIN_DURATION),
        current.snapTimes,
        pps
      );
      current.liveStart = Math.min(start, end - MIN_DURATION);
      current.liveDuration = end - current.liveStart;
    } else {
      current.liveStart = current.originStart;
      const end = snapTime(
        Math.max(
          current.originStart + MIN_DURATION,
          current.originStart + current.originDuration + delta
        ),
        current.snapTimes,
        pps
      );
      current.liveDuration = Math.max(MIN_DURATION, end - current.originStart);
    }
    if (
      current.windowStart !== undefined &&
      current.windowEnd !== undefined
    ) {
      const clamped = placeCustomClip(
        current.liveStart,
        current.liveDuration,
        {
          id: "drag",
          start: current.windowStart,
          end: current.windowEnd,
          kind: "comment",
          commentIndexes: []
        },
        current.keepSourceDuration
      );
      current.liveStart = clamped.start;
      current.liveDuration = Math.max(MIN_DURATION, clamped.duration);
    }
    paintClip(
      current.element,
      current.liveStart,
      current.liveDuration,
      current.originStart,
      pps,
      current.mode
    );
  }

  function onWindowPointerMove(event: PointerEvent): void {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) {
      return;
    }
    current.lastX = event.clientX;
    if (
      !moved.current &&
      clipPointerIntent(current.originX, event.clientX) === "click"
    ) {
      return;
    }
    event.preventDefault();
    if (!moved.current) {
      moved.current = true;
      current.element.style.willChange =
        current.mode === "move" ? "transform" : "left, width";
      callbacksRef.current.onDragStart?.();
    }
    if (frame.current) {
      return;
    }
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const active = drag.current;
      if (!active) {
        return;
      }
      liveFromPointer(active.lastX, active);
    });
  }

  function finishDrag(): void {
    const current = drag.current;
    if (!current) {
      return;
    }
    window.removeEventListener("pointermove", onWindowPointerMove, true);
    window.removeEventListener("pointerup", onWindowPointerUp, true);
    window.removeEventListener("pointercancel", onWindowPointerUp, true);
    if (frame.current) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    }
    const {
      clipId,
      mode,
      liveStart,
      liveDuration,
      element,
      originStart
    } = current;
    element.style.willChange = "";
    element.style.transform = "";
    const callbacks = callbacksRef.current;
    if (!moved.current) {
      element.style.left = `${originStart * ppsRef.current}px`;
      element.style.width = `${Math.max(current.originDuration * ppsRef.current, 18)}px`;
      drag.current = null;
      callbacks.onSeek(originStart);
      callbacks.onSelectClip?.(clipId);
      return;
    }
    element.style.left = `${liveStart * ppsRef.current}px`;
    element.style.width = `${Math.max(liveDuration * ppsRef.current, 18)}px`;
    drag.current = null;
    if (mode === "move") {
      callbacks.onMoveClip?.(clipId, liveStart);
    } else {
      callbacks.onTrimClip?.(
        clipId,
        mode,
        mode === "in" ? liveStart : liveStart + liveDuration
      );
    }
    callbacks.onDragEnd?.();
  }

  function onWindowPointerUp(event: PointerEvent): void {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) {
      return;
    }
    finishDrag();
  }

  function beginDrag(
    event: ReactPointerEvent<HTMLElement>,
    next: {
      clipId: string;
      mode: "move" | "in" | "out";
      originStart: number;
      originDuration: number;
    }
  ): void {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    const element = event.currentTarget.closest("[data-clip-id]");
    if (!(element instanceof HTMLElement)) {
      return;
    }
    if (drag.current) {
      finishDrag();
    }
    moved.current = false;
    const projectClip = timelineProject?.clips.find(
      (item) => item.id === next.clipId
    );
    const sceneWindow =
      timelineProject && projectClip
        ? sceneWindowForClip(timelineProject, projectClip)
        : undefined;
    drag.current = {
      ...next,
      pointerId: event.pointerId,
      originX: event.clientX,
      liveStart: next.originStart,
      liveDuration: next.originDuration,
      lastX: event.clientX,
      snapTimes: snapTimesFor(next.clipId),
      element,
      windowStart: sceneWindow?.start,
      windowEnd: sceneWindow?.end,
      keepSourceDuration: projectClip
        ? customKeepsSourceDuration(projectClip)
        : false
    };
    element.setPointerCapture(event.pointerId);
    window.addEventListener("pointermove", onWindowPointerMove, true);
    window.addEventListener("pointerup", onWindowPointerUp, true);
    window.addEventListener("pointercancel", onWindowPointerUp, true);
  }

  return (
    <div
      className={[
        "min-h-0 flex-1 overflow-hidden bg-panel",
        framed ? "rounded-lg border border-line" : ""
      ].join(" ")}
    >
      <div className="h-full overflow-auto">
        <div
          className="flex min-w-full"
          style={{ width: LABEL_WIDTH + canvasWidth }}
        >
          <div className="sticky left-0 z-20 shrink-0 bg-sidebar">
            <div
              className="flex items-center border-b border-r border-line px-2 text-[10px] font-medium uppercase tracking-wider text-ink-3"
              style={{ width: LABEL_WIDTH, height: SCENE_HEADER_HEIGHT }}
            >
              Scene
            </div>
            <div
              className="border-b border-r border-line px-2 py-1.5 text-[10px] font-medium uppercase tracking-wider text-ink-3"
              style={{ width: LABEL_WIDTH, height: RULER_HEIGHT }}
            >
              Tracks
            </div>
            {tracks.map((track) => {
              const Icon = TRACK_ICONS[track.id];
              const focused = focusedTrackId === track.id;
              return (
              <div
                key={track.id}
                data-track-focused={focused ? "" : undefined}
                className={[
                  "flex items-center gap-1.5 border-b border-r border-line px-2 text-[11px] text-ink-2 last:border-b-0",
                  focused
                    ? trackFocusTintClass(track.id, true)
                    : "bg-sidebar"
                ].join(" ")}
                style={{ width: LABEL_WIDTH, height: trackLaneHeight(track.id) }}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${TRACK_PIPS[track.id]}`}
                />
                <Icon
                  className={`h-3 w-3 shrink-0 ${TRACK_TITLE_COLORS[track.id]}`}
                />
                <span className={`truncate ${TRACK_TITLE_COLORS[track.id]}`}>
                  {track.label}
                </span>
              </div>
              );
            })}
          </div>
          <div
            ref={canvasRef}
            className="relative"
            style={{ width: canvasWidth }}
          >
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-0"
              style={{
                height: SCENE_HEADER_HEIGHT + RULER_HEIGHT + tracksHeight
              }}
            >
              {sceneBands.map((band, index) => (
                <div
                  key={band.id}
                  className={[
                    "absolute top-0 h-full",
                    sceneBandColumnClass(index, band.id === activeBandId)
                  ].join(" ")}
                  style={sceneBandStyle(band, pixelsPerSecond)}
                />
              ))}
            </div>
            <div
              className="relative z-[2] border-b border-line/60 bg-transparent"
              style={{ height: SCENE_HEADER_HEIGHT }}
              onClick={(event) => {
                clearFocus();
                onSeek(timeFromEvent(event));
              }}
            >
              {sceneBands.map((band, index) => {
                const active = band.id === activeBandId;
                return (
                  <button
                    key={band.id}
                    type="button"
                    data-scene-band={band.id}
                    title={band.label}
                    className={[
                      "absolute top-0 h-full truncate px-1 text-left text-[10px] font-normal leading-[20px] hover:text-ink",
                      sceneBandHeaderClass(index, active)
                    ].join(" ")}
                    style={sceneBandStyle(band, pixelsPerSecond)}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectClip?.(undefined);
                      setPinnedBandId(band.id);
                      onSeek(band.start);
                    }}
                  >
                    {band.label}
                  </button>
                );
              })}
            </div>
            <div
              className="relative z-[2] cursor-ew-resize border-b border-line bg-transparent"
              style={{ height: RULER_HEIGHT }}
              onClick={(event) => {
                clearFocus();
                onSeek(timeFromEvent(event));
              }}
            >
              {ticks.minor.map((time) => (
                <div
                  key={`m-${time}`}
                  className="absolute top-0 h-2 w-px bg-line/80"
                  style={{ left: time * pixelsPerSecond }}
                />
              ))}
              {ticks.major.map((time) => (
                <div
                  key={time}
                  className="absolute top-0 h-full border-l border-line/80 pl-1 text-[10px] tabular-nums text-ink-3"
                  style={{ left: time * pixelsPerSecond }}
                >
                  {formatTime(time)}
                </div>
              ))}
            </div>
            {tracks.map((track) => {
              const laneHeight = trackLaneHeight(track.id);
              const focused = focusedTrackId === track.id;
              return (
              <div
                key={track.id}
                data-keep-selection={
                  isCustomOverlayTrack(track.id) || track.id === "beep"
                    ? ""
                    : undefined
                }
                data-track-focused={focused ? "" : undefined}
                className={[
                  "relative z-[2] border-b border-line/40 last:border-b-0",
                  trackFocusTintClass(track.id, focused) ?? "bg-transparent"
                ].join(" ")}
                style={{ height: laneHeight }}
                onDragOver={(event) => {
                  if (
                    !onDropAsset ||
                    disabled ||
                    !timelineProject ||
                    !isCustomOverlayTrack(track.id) ||
                    !hasDraggedAsset(event.dataTransfer)
                  ) {
                    return;
                  }
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  const time = timeFromEvent(event);
                  setAssetDropHint({
                    trackId: track.id,
                    time,
                    valid: Boolean(sceneWindowAt(timelineProject, time))
                  });
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setAssetDropHint(undefined);
                  }
                }}
                onDrop={(event) => {
                  setAssetDropHint(undefined);
                  if (
                    !onDropAsset ||
                    disabled ||
                    !timelineProject ||
                    !hasDraggedAsset(event.dataTransfer)
                  ) {
                    return;
                  }
                  event.preventDefault();
                  const assetId = event.dataTransfer.getData(ASSET_DRAG_MIME);
                  const time = timeFromEvent(event);
                  const window = sceneWindowAt(timelineProject, time);
                  if (!assetId || !window) {
                    return;
                  }
                  onDropAsset({
                    assetId,
                    time,
                    commentIndex: commentIndexForWindow(window)
                  });
                }}
                onClick={(event) => {
                  const time = timeFromEvent(event);
                  onSeek(time);
                  if (!disabled && timelineProject) {
                    if (onAddBeep && track.id === "beep") {
                      focusEmptyLane(track.id);
                      onAddBeep(time);
                      return;
                    }
                    if (onAddCustom && isCustomOverlayTrack(track.id)) {
                      const window = sceneWindowAt(timelineProject, time);
                      if (window) {
                        focusEmptyLane(track.id);
                        onAddCustom({
                          trackId: track.id,
                          time,
                          commentIndex: commentIndexForWindow(window)
                        });
                        return;
                      }
                    }
                  }
                  focusEmptyLane(track.id);
                  onClearCustom?.();
                }}
              >
                {assetDropHint?.trackId === track.id ? (
                  <div
                    className={[
                      "pointer-events-none absolute inset-y-0 z-30 w-0.5",
                      assetDropHint.valid ? "bg-accent" : "bg-danger"
                    ].join(" ")}
                    style={{ left: assetDropHint.time * pixelsPerSecond }}
                  />
                ) : null}
                {track.clips.map((clip) => {
                  const peaks =
                    isAudioTrack(track.id) && clip.file
                      ? waveformPeaks?.[clip.file]
                      : undefined;
                  const selected = selectedClipId === clip.id;
                  const canTrim = Boolean(clip.editable);
                  const canMove = canMoveClipOnTimeline(clip);
                  return (
                    <div
                      key={clip.id}
                      data-clip-id={clip.id}
                      className={[
                        "absolute",
                        selected ? "z-20" : "z-10"
                      ].join(" ")}
                      style={clipStyle(clip, pixelsPerSecond, laneHeight)}
                      onClick={(event) => event.stopPropagation()}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (disabled) {
                          return;
                        }
                        if (!clipCanRemove(clip)) {
                          return;
                        }
                        onSelectClip?.(clip.id);
                        setMenu({
                          clip,
                          x: Math.min(event.clientX, window.innerWidth - 168),
                          y: Math.min(event.clientY, window.innerHeight - 96)
                        });
                      }}
                    >
                      <div
                        className={[
                          "relative h-full overflow-hidden",
                          selected
                            ? "ring-2 ring-inset ring-sky-300"
                            : "ring-1 ring-inset ring-white/10"
                        ].join(" ")}
                      >
                      <button
                        type="button"
                        disabled={disabled}
                        title={clip.label}
                        onPointerDown={(event) => {
                          if (disabled || event.button !== 0) {
                            return;
                          }
                          if (!canMove) {
                            event.stopPropagation();
                            onSelectClip?.(clip.id);
                            onSeek(clip.start);
                            return;
                          }
                          beginDrag(event, {
                            clipId: clip.id,
                            mode: "move",
                            originStart: clip.start,
                            originDuration: clip.duration
                          });
                        }}
                        className={[
                          "relative h-full w-full touch-none truncate text-left text-[10px] font-medium leading-tight",
                          peaks && peaks.length > 0 ? "px-0.5" : "px-1.5",
                          clip.placeholder
                            ? "border border-dashed border-white/20 bg-transparent text-ink-3"
                            : [
                                TRACK_COLORS[track.id],
                                peaks && peaks.length > 0
                                  ? ""
                                  : "bg-gradient-to-b from-white/15 to-transparent"
                              ].join(" "),
                          canMove
                            ? "hover:brightness-125"
                            : canTrim
                              ? "hover:brightness-125 cursor-default"
                              : "cursor-default opacity-70"
                        ].join(" ")}
                      >
                        {peaks && peaks.length > 0 ? (
                          <span className="pointer-events-none absolute inset-x-0.5 inset-y-0.5 flex items-end justify-between">
                            {sampleWaveformPeaks(
                              peaks,
                              waveformBarCount(
                                clipBarWidth(clip.duration, pixelsPerSecond)
                              )
                            ).map((peak, index) => (
                              <span
                                key={`${clip.id}-p-${index}`}
                                className={`w-px shrink-0 rounded-[0.5px] ${TRACK_PIPS[track.id]} opacity-90`}
                                style={{
                                  height: `${waveformBarHeightPercent(peak, clip.volume ?? 1)}%`
                                }}
                              />
                            ))}
                          </span>
                        ) : null}
                        <span
                          className={[
                            "pointer-events-none relative z-[1] truncate",
                            peaks && peaks.length > 0
                              ? "absolute left-1 top-0.5 max-w-[calc(100%-8px)] text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]"
                              : ""
                          ].join(" ")}
                        >
                          {clip.label}
                        </span>
                      </button>
                      {timelineProject && onTrimClip && !clip.placeholder ? (
                        <>
                          <button
                            type="button"
                            aria-label="Trim in"
                            className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize touch-none bg-transparent hover:bg-white/35"
                            disabled={disabled || !canTrim}
                            onPointerDown={(event) => {
                              beginDrag(event, {
                                clipId: clip.id,
                                mode: "in",
                                originStart: clip.start,
                                originDuration: clip.duration
                              });
                            }}
                          />
                          <button
                            type="button"
                            aria-label="Trim out"
                            className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-ew-resize touch-none bg-transparent hover:bg-white/35"
                            disabled={disabled || !canTrim}
                            onPointerDown={(event) => {
                              beginDrag(event, {
                                clipId: clip.id,
                                mode: "out",
                                originStart: clip.start,
                                originDuration: clip.duration
                              });
                            }}
                          />
                        </>
                      ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
              );
            })}
            <div
              ref={playheadRef}
              className="pointer-events-none absolute top-0 z-30 w-0.5 bg-accent"
              style={{
                left: playheadTime * pixelsPerSecond,
                height: SCENE_HEADER_HEIGHT + RULER_HEIGHT + tracksHeight
              }}
            />
          </div>
        </div>
      </div>
      {menu ? (
        <div
          ref={menuRef}
          data-keep-selection=""
          className="fixed z-50 min-w-[148px] rounded-md border border-line bg-panel py-1 shadow-lg"
          style={{ left: menu.x, top: menu.y }}
        >
          {clipCanRemove(menu.clip) ? (
            <button
              type="button"
              disabled={disabled}
              className="block w-full px-3 py-1.5 text-left text-[12px] text-danger hover:bg-danger/10 disabled:opacity-40"
              onClick={() => {
                onRemoveClip(menu.clip);
                setMenu(undefined);
              }}
            >
              Gỡ
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export const TimelineTracks = memo(TimelineTracksComponent);
