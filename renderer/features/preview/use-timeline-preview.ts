import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type {
  PreviewAudioRefs,
  PreviewAudioTrack,
  PreviewSceneState
} from "./preview-types";
import {
  getPreviewAudioTracks,
  getPreviewScene,
  previewSeekThreshold
} from "./preview-timeline";
import type { VideoTimeline } from "../../../src/types";

const EMPTY_PREVIEW_ASSETS: Record<string, string> = {};

interface UseTimelinePreviewOptions {
  timeline?: VideoTimeline;
  duration?: number;
  assets?: Record<string, string>;
  active?: boolean;
}

export interface UseTimelinePreviewResult {
  previewTime: number;
  previewPlaying: boolean;
  previewScene: PreviewSceneState | undefined;
  previewAudioTracks: PreviewAudioTrack[];
  previewTimeRef: React.RefObject<number>;
  previewVideoRef: React.RefObject<HTMLVideoElement | null>;
  previewAudioRefs: React.MutableRefObject<PreviewAudioRefs>;
  subscribePreview: (listener: PreviewClockListener) => () => void;
  setPreviewTime: (time: number) => void;
  setPreviewPlaying: (playing: boolean) => void;
  setPreviewScrubbing: (scrubbing: boolean) => void;
  togglePreview: () => void;
}

export function playingIfActive(
  playing: boolean,
  active: boolean
): boolean {
  return active ? playing : false;
}

export function shouldAdvancePreviewClock(
  playing: boolean,
  scrubbing: boolean
): boolean {
  return playing && !scrubbing;
}

export type PreviewClockMode = "play" | "snap" | "hold";

export type PreviewClockListener = (
  time: number,
  mode: PreviewClockMode
) => void;

export function useTimelinePreview({
  timeline,
  duration,
  assets = EMPTY_PREVIEW_ASSETS,
  active = true
}: UseTimelinePreviewOptions): UseTimelinePreviewResult {
  const [previewTime, setPreviewTimeState] =
    useState(0);
  const [previewPlaying, setPreviewPlayingState] =
    useState(false);
  const previewTimeRef = useRef(0);
  const playingRef = useRef(false);
  const scrubbingRef = useRef(false);
  const scrubFrameRef = useRef(0);
  const listenersRef = useRef(new Set<PreviewClockListener>());
  const previewVideoRef =
    useRef<HTMLVideoElement>(null);
  const previewAudioRefs =
    useRef<PreviewAudioRefs>({});
  const timelineRef = useRef(timeline);
  const assetsRef = useRef(assets);
  const totalDuration = duration ?? timeline?.totalDuration;
  timelineRef.current = timeline;
  assetsRef.current = assets;
  const previewAudioTracks = useMemo(
    () => (timeline ? getPreviewAudioTracks(timeline) : []),
    [timeline]
  );
  const tracksRef = useRef(previewAudioTracks);
  tracksRef.current = previewAudioTracks;
  const previewScene = useMemo(
    () =>
      timeline
        ? getPreviewScene(timeline, previewTime)
        : undefined,
    [timeline, previewTime]
  );

  const syncHookMedia = useCallback((
    time: number,
    playing: boolean,
    tight: boolean
  ): void => {
    const currentTimeline = timelineRef.current;
    if (!currentTimeline) {
      return;
    }
    const threshold = previewSeekThreshold(!tight && playing);
    const video = previewVideoRef.current;
    if (video) {
      if (video.readyState >= 1 && video.duration > 0) {
        const origin = currentTimeline.backgroundStart ?? 0;
        const target = (origin + time) % video.duration;
        if (Math.abs(video.currentTime - target) > threshold) {
          video.currentTime = target;
        }
      }
      if (playing) {
        if (video.paused) {
          void video.play().catch(() => undefined);
        }
      } else if (!video.paused) {
        video.pause();
      }
    }

    const currentAssets = assetsRef.current;
    for (const track of tracksRef.current) {
      const audio = previewAudioRefs.current[track.key];
      if (!audio || !currentAssets[track.file]) {
        continue;
      }
      const audible =
        time >= track.start &&
        time < track.start + track.duration;
      if (!audible) {
        if (!audio.paused) {
          audio.pause();
        }
        continue;
      }
      const target = time - track.start;
      const syncAudio = (): void => {
        if (audio.duration > 0 && target >= audio.duration) {
          if (!audio.paused) {
            audio.pause();
          }
          return;
        }
        if (
          audio.duration > 0 &&
          Math.abs(audio.currentTime - target) > threshold
        ) {
          audio.currentTime = target;
        }
        audio.volume = track.volume;
        if (playing) {
          if (audio.paused) {
            void audio.play().catch(() => undefined);
          }
        } else if (!audio.paused) {
          audio.pause();
        }
      };
      if (audio.readyState >= 1) {
        syncAudio();
      } else if (!audio.dataset.previewWait) {
        audio.dataset.previewWait = "1";
        audio.addEventListener(
          "loadedmetadata",
          () => {
            delete audio.dataset.previewWait;
            syncHookMedia(
              previewTimeRef.current,
              shouldAdvancePreviewClock(
                playingRef.current,
                scrubbingRef.current
              ),
              true
            );
          },
          { once: true }
        );
      }
    }
  }, []);

  const notify = useCallback((time: number, mode: PreviewClockMode): void => {
    syncHookMedia(time, mode !== "hold", mode !== "play");
    for (const listener of listenersRef.current) {
      listener(time, mode);
    }
  }, [syncHookMedia]);

  const subscribePreview = useCallback((listener: PreviewClockListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const setPreviewTime = useCallback((time: number): void => {
    previewTimeRef.current = time;
    if (scrubbingRef.current) {
      if (scrubFrameRef.current) {
        return;
      }
      scrubFrameRef.current = window.requestAnimationFrame(() => {
        scrubFrameRef.current = 0;
        if (!scrubbingRef.current) {
          return;
        }
        notify(previewTimeRef.current, "hold");
      });
      return;
    }
    notify(time, playingRef.current ? "snap" : "hold");
    setPreviewTimeState(time);
  }, [notify]);

  const setPreviewPlaying = useCallback((playing: boolean): void => {
    playingRef.current = playing;
    setPreviewPlayingState(playing);
    if (!playing) {
      setPreviewTimeState(previewTimeRef.current);
      notify(previewTimeRef.current, "hold");
    }
  }, [notify]);

  const setPreviewScrubbing = useCallback((scrubbing: boolean): void => {
    const wasScrubbing = scrubbingRef.current;
    scrubbingRef.current = scrubbing;
    if (scrubFrameRef.current) {
      window.cancelAnimationFrame(scrubFrameRef.current);
      scrubFrameRef.current = 0;
    }
    if (wasScrubbing && !scrubbing) {
      notify(
        previewTimeRef.current,
        playingRef.current ? "snap" : "hold"
      );
      setPreviewTimeState(previewTimeRef.current);
    }
  }, [notify]);

  useEffect(() => {
    return () => {
      if (scrubFrameRef.current) {
        window.cancelAnimationFrame(scrubFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (active) {
      return;
    }
    playingRef.current = false;
    setPreviewPlayingState(false);
    notify(previewTimeRef.current, "hold");
  }, [active, notify]);

  useEffect(() => {
    if (totalDuration && previewTimeRef.current <= totalDuration) {
      return;
    }
    previewTimeRef.current = 0;
    playingRef.current = false;
    setPreviewTimeState(0);
    setPreviewPlayingState(false);
    notify(0, "hold");
  }, [notify, totalDuration]);

  useEffect(() => {
    if (!previewPlaying || !totalDuration) {
      return;
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const delta = (now - last) / 1000;
      last = now;
      if (
        !shouldAdvancePreviewClock(playingRef.current, scrubbingRef.current)
      ) {
        frame = window.requestAnimationFrame(tick);
        return;
      }
      const next = previewTimeRef.current + delta;
      if (next >= totalDuration) {
        previewTimeRef.current = 0;
        playingRef.current = false;
        notify(0, "hold");
        setPreviewTimeState(0);
        setPreviewPlayingState(false);
        return;
      }
      previewTimeRef.current = next;
      notify(next, "play");
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [notify, previewPlaying, totalDuration]);

  useEffect(() => {
    if (!timeline) {
      return;
    }
    syncHookMedia(
      previewTimeRef.current,
      shouldAdvancePreviewClock(playingRef.current, scrubbingRef.current),
      true
    );
  }, [assets, previewAudioTracks, previewPlaying, syncHookMedia, timeline]);

  const togglePreview = useCallback((): void => {
    const nextPlaying = !playingRef.current;
    playingRef.current = nextPlaying;
    setPreviewPlayingState(nextPlaying);
    if (!nextPlaying) {
      setPreviewTimeState(previewTimeRef.current);
      notify(previewTimeRef.current, "hold");
      return;
    }

    // Start active audio directly from the button event so browser autoplay
    // policies treat the preview as user-initiated.
    const currentAssets = assetsRef.current;
    for (const track of tracksRef.current) {
      const audio = previewAudioRefs.current[track.key];
      const audible =
        previewTimeRef.current >= track.start &&
        previewTimeRef.current < track.start + track.duration;
      if (audio && audible && currentAssets[track.file]) {
        void audio.play().catch(() => undefined);
      }
    }
  }, [notify]);

  return {
    previewTime,
    previewPlaying,
    previewScene,
    previewAudioTracks,
    previewTimeRef,
    previewVideoRef,
    previewAudioRefs,
    subscribePreview,
    setPreviewTime,
    setPreviewPlaying,
    setPreviewScrubbing,
    togglePreview
  };
}
