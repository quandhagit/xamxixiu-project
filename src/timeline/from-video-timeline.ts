import {
  getSceneBlocks,
  getTimelineSceneEntries
} from "./timing.js";
import {
  defaultClipVolume,
  recomputeTotalDuration,
  type TimelineClip,
  type TimelineProject,
  DEFAULT_AUTO_FORMAT
} from "./project.js";
import type { VideoTimeline } from "../types.js";
import { preserveComboClips } from "./meme-combo.js";
import { preserveCustomOverlays } from "./custom-overlay.js";
import { sequenceCommentVisualClips } from "./overlay-sequence.js";
import { TOPIC_POST_COMMENT_INDEX } from "./topic-constants.js";
import {
  DEFAULT_OVERLAY_STYLE_DEFAULTS,
  type OverlayStyleDefaults
} from "../meme-style.js";

function isVideoAsset(file: string): boolean {
  return [".mp4", ".mov", ".webm", ".mkv"].some((extension) =>
    file.toLowerCase().endsWith(extension)
  );
}

function clipKind(
  trackId: TimelineClip["trackId"],
  file: string
): TimelineClip["kind"] {
  if (trackId === "title-card") {
    return "title";
  }
  if (
    trackId === "voice" ||
    trackId === "sfx" ||
    trackId === "beep" ||
    trackId === "music"
  ) {
    return "audio";
  }
  return isVideoAsset(file) ? "video" : "image";
}

function makeClip(
  partial: Omit<TimelineClip, "kind" | "volume" | "trimIn" | "sourceDuration" | "fadeIn" | "fadeOut"> &
    Partial<Pick<TimelineClip, "kind" | "volume" | "trimIn" | "sourceDuration" | "fadeIn" | "fadeOut" | "muteUnderBeep" | "x" | "y" | "scale" | "animation" | "animationDuration" | "comboId" | "sfxOffset" | "comboLocked" | "origin">>
): TimelineClip {
  return {
    kind: partial.kind ?? clipKind(partial.trackId, partial.file),
    volume: partial.volume ?? defaultClipVolume(partial.trackId),
    trimIn: partial.trimIn ?? 0,
    sourceDuration: partial.sourceDuration ?? partial.duration,
    fadeIn: partial.fadeIn ?? 0,
    fadeOut: partial.fadeOut ?? 0,
    muteUnderBeep: partial.muteUnderBeep ?? (partial.trackId === "voice"),
    x: partial.x,
    y: partial.y,
    scale: partial.scale,
    animation: partial.animation,
    animationDuration: partial.animationDuration,
    comboId: partial.comboId,
    sfxOffset: partial.sfxOffset,
    comboLocked: partial.comboLocked,
    origin: partial.origin,
    id: partial.id,
    trackId: partial.trackId,
    start: partial.start,
    duration: partial.duration,
    file: partial.file,
    label: partial.label,
    commentIndex: partial.commentIndex
  };
}

function preserveClipVolumes(
  next: TimelineClip[],
  previous: TimelineClip[]
): TimelineClip[] {
  if (previous.length === 0) {
    return next;
  }
  return next.map((clip) => {
    const prior =
      previous.find((item) => item.id === clip.id) ??
      previous.find(
        (item) =>
          item.trackId === clip.trackId &&
          item.commentIndex === clip.commentIndex &&
          item.file === clip.file
      );
    if (!prior || prior.volume === clip.volume) {
      return clip;
    }
    return {
      ...clip,
      volume: prior.volume
    };
  });
}

function preserveImageEffects(
  next: TimelineClip[],
  previous: TimelineClip[]
): TimelineClip[] {
  if (previous.length === 0) {
    return next;
  }
  return next.map((clip) => {
    if (clip.trackId !== "images") {
      return clip;
    }
    const prior =
      previous.find((item) => item.id === clip.id) ??
      previous.find(
        (item) =>
          item.trackId === "images" &&
          item.commentIndex === clip.commentIndex &&
          item.file === clip.file
      );
    if (
      !prior ||
      (prior.animation === undefined && prior.animationDuration === undefined)
    ) {
      return clip;
    }
    return {
      ...clip,
      animation: prior.animation,
      animationDuration: prior.animationDuration
    };
  });
}

export function videoTimelineToProject(
  timeline: VideoTimeline,
  previous?: TimelineProject,
  overlayDefaults: OverlayStyleDefaults = DEFAULT_OVERLAY_STYLE_DEFAULTS
): TimelineProject {
  const clips: TimelineClip[] = [];

  if (timeline.backgroundFile) {
    clips.push(makeClip({
      id: "background",
      trackId: "background",
      start: 0,
      duration: Math.max(timeline.totalDuration, 1),
      file: timeline.backgroundFile,
      label: "Background",
      trimIn: timeline.backgroundStart ?? 0,
      ...(timeline.backgroundSourceDuration
        ? { sourceDuration: timeline.backgroundSourceDuration }
        : {})
    }));
  }

  if (timeline.musicFile) {
    clips.push(makeClip({
      id: "music",
      trackId: "music",
      start: 0,
      duration: Math.max(timeline.totalDuration, 1),
      file: timeline.musicFile,
      label: "Music"
    }));
  }

  if (timeline.topicIntro) {
    if (timeline.topicIntro.titleCardFile) {
      const previousTitle = previous?.clips.find(
        (clip) => clip.id === "title-card"
      );
      clips.push(makeClip({
        id: "title-card",
        trackId: "title-card",
        start: 0,
        duration: timeline.topicIntro.blocksDuration,
        file: timeline.topicIntro.titleCardFile,
        label: timeline.topicIntro.title || "Title card",
        animation: "slide-up",
        animationDuration: timeline.topicIntro.animationDuration,
        x: previousTitle?.x ?? overlayDefaults.titleX,
        y: previousTitle?.y ?? overlayDefaults.titleY
      }));
    }
    if (timeline.topicIntro.openSfxFile) {
      clips.push(makeClip({
        id: "topic-open-sfx",
        trackId: "sfx",
        start: 0,
        duration: timeline.topicIntro.openSfxDuration ?? 0,
        file: timeline.topicIntro.openSfxFile,
        label: "Open SFX"
      }));
    }
    if (
      timeline.topicIntro.case === "long" &&
      timeline.topicIntro.titleVoiceFile
    ) {
      clips.push(makeClip({
        id: "topic-title-voice",
        trackId: "voice",
        start: timeline.topicIntro.animationDuration,
        duration: timeline.topicIntro.titleVoiceDuration,
        file: timeline.topicIntro.titleVoiceFile,
        label: "Title voice",
        muteUnderBeep: true
      }));
    }
  }

  for (const entry of getTimelineSceneEntries(timeline)) {
    const isTopic =
      entry.scene.id === "topic" ||
      entry.scene.commentIndex === null;
    for (const block of getSceneBlocks(entry.scene)) {
      clips.push(makeClip({
        id: `image-${entry.scene.id}-${block.commentIndex}`,
        trackId: "images",
        start: entry.start + block.imageStart,
        duration: block.imageDuration,
        file: block.imageFile,
        label: isTopic ? "Topic" : `Comment ${block.commentIndex}`,
        commentIndex: isTopic ? null : block.commentIndex,
        scale: block.imageScale,
        x: block.imageX,
        y: block.imageY
      }));
      clips.push(makeClip({
        id: `voice-${entry.scene.id}-${block.commentIndex}`,
        trackId: "voice",
        start: entry.start + block.audioStart,
        duration: block.audioDuration,
        file: block.audioFile,
        label: isTopic ? "Topic voice" : `Voice ${block.commentIndex}`,
        commentIndex: isTopic ? null : block.commentIndex,
        muteUnderBeep: true
      }));
      const postVoiceStart = block.audioStart + block.audioDuration;
      for (const [overlayIndex, overlay] of block.overlays.entries()) {
        const video = overlay.type === "meme" && isVideoAsset(overlay.file);
        const trackId = overlay.type === "sfx"
          ? "sfx"
          : video
            ? "video"
            : "meme";
        const isPostTopic =
          isTopic && overlay.start + 0.001 >= postVoiceStart;
        clips.push(makeClip({
          id: isPostTopic
            ? `${trackId}-topic-post-${overlayIndex}`
            : `${trackId}-${entry.scene.id}-${block.commentIndex}-${overlayIndex}`,
          trackId,
          start: entry.start + overlay.start,
          duration: overlay.duration,
          file: overlay.file,
          label: isPostTopic ? `${overlay.type} after topic` : overlay.type,
          commentIndex: isTopic
            ? (isPostTopic ? TOPIC_POST_COMMENT_INDEX : null)
            : block.commentIndex,
          fadeIn: overlay.fadeIn ?? 0,
          scale: overlay.scale,
          x: overlay.x,
          y: overlay.y,
          animation: overlay.animation,
          animationDuration: overlay.animationDuration,
          comboId: overlay.comboId,
          sfxOffset: overlay.sfxOffset,
          comboLocked: overlay.comboLocked
        }));
      }
    }
  }

  const withCombos = preserveComboClips(clips, previous?.clips ?? []);
  const withImageEffects = preserveImageEffects(
    withCombos,
    previous?.clips ?? []
  );
  sequenceCommentVisualClips(withImageEffects);
  const withCustom = preserveCustomOverlays(
    withImageEffects,
    previous?.clips ?? [],
    previous
  );
  const withVolumes = preserveClipVolumes(
    withCustom,
    previous?.clips ?? []
  );

  return recomputeTotalDuration({
    version: 1,
    canvas: timeline.canvas,
    totalDuration: timeline.totalDuration,
    clips: withVolumes,
    backgroundStart: timeline.backgroundStart,
    settings: previous?.settings ?? { ...DEFAULT_AUTO_FORMAT }
  });
}
