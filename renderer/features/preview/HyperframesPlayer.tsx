"use client";

import { Maximize2, Minimize2, Pause, Play } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  PointerEvent as ReactPointerEvent
} from "react";
import {
  clipMutesVideoElement,
  type TimelineClip,
  type TimelineProject
} from "../../../src/timeline/project";
import {
  canMoveClipOnPreview,
  canResizeClipOnPreview,
  clipPositionFromPointer,
  previewPointerMoved,
  snapClipToCenter
} from "../../../src/timeline/clip-position";
import {
  clipAnimationLabel,
  clipFlyUpProgress,
  clipFlyUpTopPercent,
  clipHasTimedMotion,
  clipMotionName,
  clipShakeOffsetPercent,
  clipSlideLeftPercent,
  clipUsesFlyUp,
  clipZoomMultiplier
} from "../../../src/timeline/clip-motion";
import {
  TOPIC_TITLE_CENTER_FRACTION,
  TOPIC_TITLE_TRANSFORM_Y,
  TOPIC_TITLE_WIDTH_FRACTION
} from "../../../src/timeline/topic-constants";
import {
  previewProgressPercent,
  previewSeekThreshold,
  previewTimeFromBar
} from "./preview-timeline";
import type { PreviewClockListener } from "./use-timeline-preview";
import {
  isPreviewFullscreen,
  previewFrameClass,
  PREVIEW_OVERFLOW_SHADE_STYLE,
  PREVIEW_PASTEBOARD_PADDING,
  previewHostClass,
  previewStageBoxStyle,
  previewStageMode,
  previewStageScale
} from "./preview-chrome";
import { ResizeHandles } from "./ResizeHandles";
import {
  commentCaptureCardStyle,
  DEFAULT_COMMENT_CAPTURE_STYLE,
  type CommentCaptureStyle
} from "../../../src/capture-style";
import {
  DEFAULT_TOPIC_TITLE_STYLE,
  overlayCanvasPx,
  topicTitleCardStyle,
  type TopicTitleStyle
} from "../../../src/topic-title-style";
import {
  DEFAULT_IMAGE_EFFECT,
  imageEffectLeftPercent,
  imageEffectOpacity,
  imageEffectProgress,
  imageEffectScale,
  imageEffectTopPercent,
  resolveClipImageEffect,
  type ImageEffectStyle
} from "../../../src/image-effect";
import {
  DEFAULT_WATERMARK_STYLE,
  WATERMARK_CANVAS,
  watermarkHasText,
  watermarkOpacity,
  watermarkPoint,
  type WatermarkStyle
} from "../../../src/watermark-style";

const TRACK_Z: Record<string, number> = {
  background: 0,
  images: 1,
  "title-card": 2,
  meme: 3,
  video: 4,
  watermark: 5
};

function clipActive(clip: TimelineClip, time: number): boolean {
  return time >= clip.start && time < clip.start + clip.duration;
}

function clipOpacity(clip: TimelineClip, time: number): number {
  const local = time - clip.start;
  let opacity = 1;
  if (clip.fadeIn > 0 && local < clip.fadeIn) {
    opacity *= local / clip.fadeIn;
  }
  if (clip.fadeOut > 0 && local > clip.duration - clip.fadeOut) {
    opacity *= Math.max(0, clip.duration - local) / clip.fadeOut;
  }
  return Math.max(0, Math.min(1, opacity));
}

function clipNeedsLiveFrame(
  clip: TimelineClip,
  time: number,
  imageEffect: ImageEffectStyle
): boolean {
  if (!clipActive(clip, time)) {
    return false;
  }
  const local = time - clip.start;
  if (clip.fadeIn > 0 && local < clip.fadeIn) {
    return true;
  }
  if (clip.fadeOut > 0 && local > clip.duration - clip.fadeOut) {
    return true;
  }
  if (clip.trackId === "images") {
    const effect = resolveClipImageEffect(clip, imageEffect);
    if (
      effect.entrance !== "none" &&
      imageEffectProgress(local, effect.duration) < 1
    ) {
      return true;
    }
  }
  return (
    clipHasTimedMotion(clip) &&
    clipFlyUpProgress(local, clip.animationDuration) < 1
  );
}

function applyLiveStyle(element: HTMLElement, style: CSSProperties): void {
  if (typeof style.left === "string") {
    element.style.left = style.left;
  }
  if (typeof style.top === "string") {
    element.style.top = style.top;
  }
  if (typeof style.transform === "string") {
    element.style.transform = style.transform;
  }
  if (typeof style.opacity === "number") {
    element.style.opacity = String(style.opacity);
  }
}

function syncClipMedia(
  media: HTMLMediaElement,
  clip: TimelineClip,
  time: number,
  playing: boolean,
  audible: boolean,
  tight: boolean
): void {
  if (!clipActive(clip, time)) {
    if (!media.paused) {
      media.pause();
    }
    return;
  }
  const target = Math.max(0, clip.trimIn + (time - clip.start));
  if (media.readyState >= 1 && media.duration > 0) {
    if (target >= media.duration) {
      if (!media.paused) {
        media.pause();
      }
      return;
    }
    const drift = Math.abs(media.currentTime - target);
    const limit = previewSeekThreshold(!tight && playing && !media.paused);
    if (drift > limit) {
      media.currentTime = Math.min(target, media.duration - 0.01);
    }
  }
  media.volume = audible ? Math.max(0, Math.min(1, clip.volume)) : 0;
  media.muted = clipMutesVideoElement(clip) || !audible;
  if (playing && audible) {
    if (media.paused) {
      void media.play().catch(() => undefined);
    }
  } else if (!media.paused) {
    media.pause();
  }
}

function mutedByBeep(
  project: TimelineProject,
  clip: TimelineClip,
  time: number
): boolean {
  if (!clip.muteUnderBeep) {
    return false;
  }
  return project.clips.some(
    (other) =>
      other.trackId === "beep" &&
      time >= other.start &&
      time < other.start + other.duration
  );
}

function visualStyle(
  clip: TimelineClip,
  time: number,
  captureStyle: CommentCaptureStyle = DEFAULT_COMMENT_CAPTURE_STYLE,
  titleStyle: TopicTitleStyle = DEFAULT_TOPIC_TITLE_STYLE,
  imageEffect: ImageEffectStyle = DEFAULT_IMAGE_EFFECT
): CSSProperties {
  let opacity = clipOpacity(clip, time);
  if (clip.trackId === "background") {
    return {
      position: "absolute",
      inset: 0,
      width: "100%",
      height: "100%",
      objectFit: "cover",
      opacity,
      zIndex: TRACK_Z.background
    };
  }
  const defaultScale =
    clip.trackId === "title-card" ? TOPIC_TITLE_WIDTH_FRACTION : 1;
  const restScale = clip.scale ?? defaultScale;
  const x = clip.x ?? 0;
  const y =
    clip.y ??
    (clip.trackId === "title-card" ? 1 - TOPIC_TITLE_CENTER_FRACTION * 2 : 0);
  let top = 50 - y * 50;
  let left = 50 + x * 50;
  let zoom = 1;
  const clipEffect = resolveClipImageEffect(clip, imageEffect);
  const useImageEffect =
    clip.trackId === "images" && clipEffect.entrance !== "none";
  if (useImageEffect) {
    const progress = imageEffectProgress(
      time - clip.start,
      clipEffect.duration
    );
    left = imageEffectLeftPercent(clipEffect.entrance, left, progress);
    top = imageEffectTopPercent(clipEffect.entrance, top, progress);
    zoom = imageEffectScale(clipEffect.entrance, progress);
    opacity *= imageEffectOpacity(clipEffect.entrance, progress);
  } else {
    const progress = clipFlyUpProgress(
      time - clip.start,
      clip.animationDuration
    );
    const motion = clipMotionName(clip);
    if (clipUsesFlyUp(clip)) {
      top = clipFlyUpTopPercent({
        restTopPercent: top,
        progress
      });
    }
    if (motion === "slide-left") {
      left = clipSlideLeftPercent(left, progress);
    }
    zoom = motion === "zoom-in" ? clipZoomMultiplier(progress) : 1;
  }
  const shake =
    !useImageEffect && clipMotionName(clip) === "shake"
      ? clipShakeOffsetPercent(
          clipFlyUpProgress(time - clip.start, clip.animationDuration)
        )
      : 0;
  const shakeShift = shake ? ` translateX(${shake}%)` : "";
  return {
    position: "absolute",
    width: `${restScale * 100}%`,
    // Export sizes meme/video by width only, so the preview must not cap
    // them either when scale > 1 (Tailwind base sets img/video
    // max-width: 100%).
    ...(canResizeClipOnPreview(clip)
      ? { maxWidth: "none" }
      : { maxHeight: "100%" }),
    left: `${left}%`,
    top: `${top}%`,
    transform: `translate(-50%, -50%)${shakeShift} scale(${zoom})`,
    transformOrigin: "center center",
    objectFit: "contain",
    opacity,
    zIndex: TRACK_Z[clip.trackId] ?? 1,
    ...(clip.trackId === "images"
      ? commentCaptureCardStyle(captureStyle)
      : {}),
    ...(clip.trackId === "title-card"
      ? topicTitleCardStyle(titleStyle)
      : {})
  };
}

function PreviewClip({
  clip,
  src,
  time,
  playing,
  muted,
  visible,
  selected,
  dragging,
  captureStyle,
  titleStyle,
  imageEffect,
  onMedia,
  onSelect,
  onMovePointerDown,
  onMovePointerMove,
  onMovePointerUp
}: {
  clip: TimelineClip;
  src?: string;
  time: number;
  playing: boolean;
  muted: boolean;
  visible: boolean;
  selected?: boolean;
  dragging?: boolean;
  captureStyle?: CommentCaptureStyle;
  titleStyle?: TopicTitleStyle;
  imageEffect?: ImageEffectStyle;
  onMedia?: (element: HTMLMediaElement | null) => void;
  onSelect?: () => void;
  onMovePointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onMovePointerMove?: (event: ReactPointerEvent<HTMLElement>) => void;
  onMovePointerUp?: (event: ReactPointerEvent<HTMLElement>) => void;
}): React.ReactElement {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  function bindMedia(element: HTMLVideoElement | HTMLAudioElement | null): void {
    mediaRef.current = element;
    onMedia?.(element);
  }

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) {
      return;
    }
    if (!visible) {
      if (!media.paused) {
        media.pause();
      }
      return;
    }
    const target = Math.max(0, clip.trimIn + (time - clip.start));
    const sync = (): void => {
      if (media.duration > 0 && target >= media.duration) {
        if (!media.paused) {
          media.pause();
        }
        return;
      }
      if (
        media.duration > 0 &&
        Math.abs(media.currentTime - target) >
          previewSeekThreshold(playing && !media.paused)
      ) {
        media.currentTime = Math.min(target, media.duration - 0.01);
      }
      media.volume = muted ? 0 : Math.max(0, Math.min(1, clip.volume));
      media.muted = clipMutesVideoElement(clip) || muted;
      if (playing && !muted) {
        if (media.paused) {
          void media.play().catch(() => undefined);
        }
      } else if (!media.paused) {
        media.pause();
      }
    };
    if (media.readyState >= 1) {
      sync();
      return;
    }
    media.addEventListener("loadedmetadata", sync, { once: true });
    return () => media.removeEventListener("loadedmetadata", sync);
  }, [
    clip.start,
    clip.trimIn,
    clip.volume,
    clip.kind,
    clip.trackId,
    muted,
    playing,
    time,
    visible
  ]);

  if (clip.kind === "audio") {
    return (
      <audio
        ref={bindMedia}
        className="hidden"
        src={src}
        preload="auto"
        playsInline
      />
    );
  }

  const hidden = visible ? undefined : "hidden";
  const movable = visible && canMoveClipOnPreview(clip);
  const clipStyle = visualStyle(
    clip,
    time,
    captureStyle,
    titleStyle,
    imageEffect
  );
  const style: CSSProperties = {
    ...clipStyle,
    cursor: movable ? (dragging ? "grabbing" : "grab") : undefined,
    ...(selected && visible
      ? { boxShadow: "0 0 0 1px rgba(255,255,255,0.75)" }
      : {}),
    touchAction: movable ? "none" : undefined
  };
  const moveProps = {
    "data-clip-id": clip.id,
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button === 0) {
        onSelect?.();
      }
      onMovePointerDown?.(event);
    },
    ...(movable
      ? {
          draggable: false as const,
          onDragStart: (event: ReactDragEvent<HTMLElement>) => {
            event.preventDefault();
          },
          onPointerMove: onMovePointerMove,
          onPointerUp: onMovePointerUp,
          onPointerCancel: onMovePointerUp
        }
      : {})
  };
  if (clip.kind === "video") {
    return (
      <video
        ref={bindMedia}
        className={hidden}
        src={src}
        playsInline
        muted={clipMutesVideoElement(clip)}
        style={style}
        {...moveProps}
      />
    );
  }

  if (clip.trackId === "title-card" || clip.kind === "title") {
    return (
      <div className={hidden} style={style} {...moveProps}>
        {clip.label}
      </div>
    );
  }

  return (
    <img
      className={hidden}
      src={src}
      alt={clip.label}
      style={style}
      {...moveProps}
    />
  );
}

interface OverlayDrag {
  pointerId: number;
  clipId: string;
  originX: number;
  originY: number;
  startX: number;
  startY: number;
  liveX: number;
  liveY: number;
  stageWidth: number;
  stageHeight: number;
  moved: boolean;
}

function paintOverlayPosition(element: HTMLElement, x: number, y: number): void {
  element.style.left = `${50 + x * 50}%`;
  element.style.top = `${50 - y * 50}%`;
}

function PreviewSeekBar({
  time,
  duration,
  onSeek,
  onScrubbingChange,
  subscribeTime
}: {
  time: number;
  duration: number;
  onSeek: (time: number) => void;
  onScrubbingChange?: (scrubbing: boolean) => void;
  subscribeTime?: (listener: PreviewClockListener) => () => void;
}): React.ReactElement {
  const barRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const percent = previewProgressPercent(time, duration);

  useEffect(() => {
    if (!subscribeTime) {
      return;
    }
    return subscribeTime((next) => {
      const nextPercent = previewProgressPercent(next, duration);
      if (fillRef.current) {
        fillRef.current.style.width = `${nextPercent}%`;
      }
      if (knobRef.current) {
        knobRef.current.style.left = `${nextPercent}%`;
      }
    });
  }, [duration, subscribeTime]);

  useEffect(() => {
    return () => onScrubbingChange?.(false);
  }, [onScrubbingChange]);

  function seekAt(clientX: number): void {
    const bar = barRef.current;
    if (!bar) {
      return;
    }
    onSeek(previewTimeFromBar(clientX, bar.getBoundingClientRect(), duration));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    onScrubbingChange?.(true);
    seekAt(event.clientX);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return;
    }
    seekAt(event.clientX);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onScrubbingChange?.(false);
  }

  return (
    <div
      ref={barRef}
      role="slider"
      aria-label="Tua preview"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={time}
      className="relative h-5 cursor-pointer touch-none py-1.5"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/25" />
      <div
        ref={fillRef}
        className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-white"
        style={{ width: `${percent}%` }}
      />
      <div
        ref={knobRef}
        className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
        style={{ left: `${percent}%` }}
      />
    </div>
  );
}

export const HyperframesPlayer = memo(function HyperframesPlayer({
  project,
  assets,
  currentTime,
  playing,
  selectedClipId,
  captureStyle = DEFAULT_COMMENT_CAPTURE_STYLE,
  titleStyle = DEFAULT_TOPIC_TITLE_STYLE,
  imageEffect = DEFAULT_IMAGE_EFFECT,
  watermarkStyle = DEFAULT_WATERMARK_STYLE,
  onToggle,
  onSeek,
  onScrubbingChange,
  onSelectClip,
  onPositionCommit,
  onScaleCommit,
  timeRef,
  subscribeTime
}: {
  project?: TimelineProject;
  assets: Record<string, string>;
  currentTime: number;
  playing: boolean;
  selectedClipId?: string;
  captureStyle?: CommentCaptureStyle;
  titleStyle?: TopicTitleStyle;
  imageEffect?: ImageEffectStyle;
  watermarkStyle?: WatermarkStyle;
  onToggle: () => void;
  onSeek?: (time: number) => void;
  onScrubbingChange?: (scrubbing: boolean) => void;
  onSelectClip?: (clipId: string | undefined) => void;
  onPositionCommit?: (clipId: string, x: number, y: number) => void;
  onScaleCommit?: (clipId: string, scale: number) => void;
  timeRef?: React.RefObject<number>;
  subscribeTime?: (listener: PreviewClockListener) => () => void;
}): React.ReactElement {
  const mediaRefs = useRef<Record<string, HTMLMediaElement | null>>({});
  const hostRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLParagraphElement>(null);
  const timeLabelRef = useRef<HTMLSpanElement>(null);
  const watermarkRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<OverlayDrag | null>(null);
  const shownRef = useRef(new Set<string>());
  const liveRef = useRef(new Set<string>());
  const [draggingId, setDraggingId] = useState<string>();
  const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [overlayFullscreen, setOverlayFullscreen] = useState(false);
  const clips = project?.clips ?? [];
  const duration = Math.max(project?.totalDuration ?? 1, 1);
  const renderTime = timeRef?.current ?? currentTime;
  const stageMode = previewStageMode({
    native: nativeFullscreen,
    overlay: overlayFullscreen
  });
  const [stageScale, setStageScale] = useState(1);
  const frameState = useRef({
    project,
    playing,
    captureStyle,
    titleStyle,
    imageEffect,
    watermarkStyle,
    duration
  });
  frameState.current = {
    project,
    playing,
    captureStyle,
    titleStyle,
    imageEffect,
    watermarkStyle,
    duration
  };

  useEffect(() => {
    if (!subscribeTime) {
      return;
    }
    return subscribeTime((time, mode) => {
      const frame = frameRef.current;
      const current = frameState.current;
      const currentProject = current.project;
      if (!frame || !currentProject) {
        return;
      }
      const playingNow = mode !== "hold" && current.playing;
      const tight = mode !== "play";
      const nodes = new Map<string, HTMLElement>();
      frame.querySelectorAll<HTMLElement>("[data-clip-id]").forEach((node) => {
        const id = node.dataset.clipId;
        if (id) {
          nodes.set(id, node);
        }
      });
      const dragging = dragRef.current?.clipId;
      for (const clip of currentProject.clips) {
        const active = clipActive(clip, time);
        const wasShown = shownRef.current.has(clip.id);
        const node = nodes.get(clip.id);
        if (node && clip.kind !== "audio") {
          if (wasShown !== active) {
            node.classList.toggle("hidden", !active);
          }
          const live = clipNeedsLiveFrame(clip, time, current.imageEffect);
          const wasLive = liveRef.current.has(clip.id);
          if (active && dragging !== clip.id && (!wasShown || live || wasLive)) {
            applyLiveStyle(
              node,
              visualStyle(
                clip,
                time,
                current.captureStyle,
                current.titleStyle,
                current.imageEffect
              )
            );
          }
          if (live) {
            liveRef.current.add(clip.id);
          } else {
            liveRef.current.delete(clip.id);
          }
        }
        if (active) {
          shownRef.current.add(clip.id);
        } else {
          shownRef.current.delete(clip.id);
          liveRef.current.delete(clip.id);
        }
        const media = mediaRefs.current[clip.id];
        if (media) {
          const ducked =
            clip.kind === "audio" &&
            mutedByBeep(currentProject, clip, time);
          syncClipMedia(
            media,
            clip,
            time,
            playingNow,
            !ducked,
            tight || (active && !wasShown)
          );
        }
      }
      if (watermarkRef.current && watermarkHasText(current.watermarkStyle)) {
        const point = watermarkPoint(
          time,
          current.watermarkStyle,
          WATERMARK_CANVAS
        );
        watermarkRef.current.style.left = `${point.x}px`;
        watermarkRef.current.style.top = `${point.y}px`;
      }
      if (timeLabelRef.current) {
        timeLabelRef.current.textContent = `${time.toFixed(1)}/${current.duration.toFixed(1)}s`;
      }
      if (labelRef.current) {
        const visible = currentProject.clips.filter(
          (clip) => clip.kind !== "audio" && clipActive(clip, time)
        );
        const flying = visible.find(
          (clip) =>
            clipHasTimedMotion(clip) &&
            clipFlyUpProgress(time - clip.start, clip.animationDuration) < 1
        );
        labelRef.current.textContent = flying
          ? `${flying.label} · ${clipAnimationLabel(flying)}`
          : visible[visible.length - 1]?.label ?? "Timeline";
      }
    });
  }, [subscribeTime]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    function update(): void {
      setStageScale(previewStageScale(frame?.clientWidth ?? 0));
    }
    update();
    if (!frame) {
      return;
    }
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [stageMode]);

  useEffect(() => {
    function onFullscreenChange(): void {
      const active = isPreviewFullscreen(
        hostRef.current,
        document.fullscreenElement
      );
      setNativeFullscreen(active);
      if (active) {
        setOverlayFullscreen(false);
      }
    }

    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!overlayFullscreen) {
      return;
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setOverlayFullscreen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlayFullscreen]);

  const activeLabel = useMemo(() => {
    const visible = clips.filter(
      (clip) => clip.kind !== "audio" && clipActive(clip, renderTime)
    );
    const flying = visible.find((clip) => {
      return (
        clipHasTimedMotion(clip) &&
        clipFlyUpProgress(renderTime - clip.start, clip.animationDuration) < 1
      );
    });
    if (flying) {
      return `${flying.label} · ${clipAnimationLabel(flying)}`;
    }
    return visible[visible.length - 1]?.label ?? "Timeline";
  }, [clips, renderTime]);

  function handleToggle(): void {
    if (!playing && project) {
      for (const clip of project.clips) {
        if (
          (clip.kind !== "audio" && clip.kind !== "video") ||
          !clipActive(clip, renderTime)
        ) {
          continue;
        }
        const media = mediaRefs.current[clip.id];
        if (
          media &&
          assets[clip.file] &&
          !(clip.kind === "audio" && mutedByBeep(project, clip, renderTime))
        ) {
          void media.play().catch(() => undefined);
        }
      }
    }
    onToggle();
  }

  async function toggleFullscreen(): Promise<void> {
    if (nativeFullscreen) {
      await document.exitFullscreen?.();
      return;
    }
    if (overlayFullscreen) {
      setOverlayFullscreen(false);
      return;
    }
    const host = hostRef.current;
    if (!host) {
      return;
    }
    try {
      if (typeof host.requestFullscreen === "function") {
        await host.requestFullscreen();
        return;
      }
    } catch {
      // Electron/webview may deny native fullscreen.
    }
    setOverlayFullscreen(true);
  }

  function beginOverlayDrag(
    event: ReactPointerEvent<HTMLElement>,
    clip: TimelineClip
  ): void {
    if (event.button !== 0 || !canMoveClipOnPreview(clip)) {
      return;
    }
    const frame = frameRef.current;
    if (!frame) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSelectClip?.(clip.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = frame.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      clipId: clip.id,
      originX: event.clientX,
      originY: event.clientY,
      startX: clip.x ?? 0,
      startY:
        clip.y ??
        (clip.trackId === "title-card" ? TOPIC_TITLE_TRANSFORM_Y : 0),
      liveX: clip.x ?? 0,
      liveY:
        clip.y ??
        (clip.trackId === "title-card" ? TOPIC_TITLE_TRANSFORM_Y : 0),
      stageWidth: rect.width,
      stageHeight: rect.height,
      moved: false
    };
  }

  function moveOverlayDrag(event: ReactPointerEvent<HTMLElement>): void {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) {
      return;
    }
    if (
      !current.moved &&
      !previewPointerMoved(
        current.originX,
        current.originY,
        event.clientX,
        event.clientY
      )
    ) {
      return;
    }
    if (!current.moved) {
      current.moved = true;
      setDraggingId(current.clipId);
    }
    const next = clipPositionFromPointer({
      originX: current.originX,
      originY: current.originY,
      startClipX: current.startX,
      startClipY: current.startY,
      clientX: event.clientX,
      clientY: event.clientY,
      stageWidth: current.stageWidth,
      stageHeight: current.stageHeight
    });
    const snapped = snapClipToCenter({
      x: next.x,
      y: next.y,
      stageWidth: current.stageWidth,
      stageHeight: current.stageHeight
    });
    current.liveX = snapped.x;
    current.liveY = snapped.y;
    paintOverlayPosition(event.currentTarget, snapped.x, snapped.y);
    setSnapGuides((guides) =>
      guides.x === snapped.snapX && guides.y === snapped.snapY
        ? guides
        : { x: snapped.snapX, y: snapped.snapY }
    );
  }

  function endOverlayDrag(event: ReactPointerEvent<HTMLElement>): void {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) {
      return;
    }
    dragRef.current = null;
    setDraggingId(undefined);
    setSnapGuides({ x: false, y: false });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (current.moved) {
      onPositionCommit?.(current.clipId, current.liveX, current.liveY);
    }
  }

  if (!project) {
    return <div className="hidden" />;
  }

  const expanded = stageMode !== "docked";
  const resizeClip = selectedClipId
    ? clips.find(
        (clip) =>
          clip.id === selectedClipId &&
          canResizeClipOnPreview(clip) &&
          Boolean(assets[clip.file])
      )
    : undefined;

  function clipNode(clipId: string): HTMLElement | null {
    return (
      frameRef.current?.querySelector<HTMLElement>(
        `[data-clip-id="${CSS.escape(clipId)}"]`
      ) ?? null
    );
  }

  return (
    <>
      {stageMode === "overlay" ? (
        <div
          className={`box-content aspect-[9/16] h-[min(52vh,480px)] shrink-0 ${PREVIEW_PASTEBOARD_PADDING}`}
          aria-hidden
        />
      ) : null}
    <div ref={hostRef} className={previewHostClass(stageMode)}>
      <div
        ref={frameRef}
        className={previewFrameClass(stageMode)}
        onDoubleClick={() => void toggleFullscreen()}
      >
        <div style={previewStageBoxStyle(stageScale)}>
        {clips.map((clip) => {
          const src = assets[clip.file];
          if (!src && clip.trackId !== "title-card") {
            return null;
          }
          const visible = clipActive(clip, renderTime);
          const muted =
            clip.kind === "audio" && mutedByBeep(project, clip, renderTime);
          return (
            <PreviewClip
              key={clip.id}
              clip={clip}
              src={src}
              time={renderTime}
              playing={playing}
              muted={muted}
              visible={visible}
              selected={selectedClipId === clip.id}
              dragging={draggingId === clip.id}
              captureStyle={captureStyle}
              titleStyle={titleStyle}
              imageEffect={imageEffect}
              onSelect={() => onSelectClip?.(clip.id)}
              onMovePointerDown={(event) => beginOverlayDrag(event, clip)}
              onMovePointerMove={moveOverlayDrag}
              onMovePointerUp={endOverlayDrag}
              onMedia={
                clip.kind === "audio" || clip.kind === "video"
                  ? (element) => {
                      mediaRefs.current[clip.id] = element;
                    }
                  : undefined
              }
            />
          );
        })}
        {watermarkHasText(watermarkStyle) ? (
          <div
            ref={watermarkRef}
            style={{
              position: "absolute",
              left: `${watermarkPoint(renderTime, watermarkStyle, WATERMARK_CANVAS).x}px`,
              top: `${watermarkPoint(renderTime, watermarkStyle, WATERMARK_CANVAS).y}px`,
              fontFamily: watermarkStyle.fontFamily,
              fontSize: `${overlayCanvasPx(watermarkStyle.fontSize)}px`,
              fontWeight: 700,
              color: watermarkStyle.color,
              whiteSpace: "nowrap",
              lineHeight: 1.25,
              pointerEvents: "none",
              zIndex: TRACK_Z.watermark,
              opacity: watermarkOpacity(watermarkStyle)
            }}
          >
            {watermarkStyle.text}
          </div>
        ) : null}
        </div>
        {stageMode === "docked" ? (
          <div aria-hidden style={PREVIEW_OVERFLOW_SHADE_STYLE} />
        ) : null}
        {draggingId && snapGuides.x ? (
          <div
            aria-hidden
            data-snap-guide="vertical"
            className="pointer-events-none absolute inset-y-0 left-1/2 z-[16] w-px -translate-x-1/2 bg-fuchsia-400"
          />
        ) : null}
        {draggingId && snapGuides.y ? (
          <div
            aria-hidden
            data-snap-guide="horizontal"
            className="pointer-events-none absolute inset-x-0 top-1/2 z-[16] h-px -translate-y-1/2 bg-fuchsia-400"
          />
        ) : null}
        {resizeClip ? (
          <ResizeHandles
            key={resizeClip.id}
            containerRef={frameRef}
            boundsRef={stageMode === "docked" ? hostRef : frameRef}
            getTarget={() => clipNode(resizeClip.id)}
            scale={resizeClip.scale ?? 1}
            zIndex={15}
            onResize={(scale) => {
              const node = clipNode(resizeClip.id);
              if (node) {
                node.style.width = `${scale * 100}%`;
              }
            }}
            onResizeEnd={(scale, changed) => {
              if (changed) {
                onScaleCommit?.(resizeClip.id, scale);
              }
            }}
          />
        ) : null}
        <div
          className={[
            "pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 to-transparent",
            expanded ? "p-3" : "p-1.5"
          ].join(" ")}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div className="pointer-events-auto flex flex-col gap-1">
            {expanded && onSeek ? (
              <PreviewSeekBar
                time={renderTime}
                duration={duration}
                onSeek={onSeek}
                onScrubbingChange={onScrubbingChange}
                subscribeTime={subscribeTime}
              />
            ) : null}
            <div className="flex items-center gap-1">
            <button
              type="button"
              title={playing ? "Pause" : "Play"}
              aria-label={playing ? "Pause" : "Play"}
              onClick={handleToggle}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-hover"
            >
              {playing ? (
                <Pause className="h-3.5 w-3.5" fill="currentColor" />
              ) : (
                <Play className="h-3.5 w-3.5" fill="currentColor" />
              )}
            </button>
            <p
              ref={labelRef}
              className="min-w-0 flex-1 truncate text-[11px] text-white/85"
            >
              {activeLabel}
            </p>
            <span
              ref={timeLabelRef}
              className="shrink-0 text-[10px] tabular-nums text-white/70"
            >
              {renderTime.toFixed(1)}/{duration.toFixed(1)}s
            </span>
            <button
              type="button"
              title={expanded ? "Thu nhỏ" : "Toàn màn hình"}
              aria-label={expanded ? "Thu nhỏ" : "Toàn màn hình"}
              onClick={() => void toggleFullscreen()}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/15 text-white hover:bg-white/25"
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    </>
  );
});
