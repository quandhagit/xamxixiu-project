"use client";

import { useEffect, useRef, useState } from "react";
import type { Asset } from "../../../src/assets/library";
import { cn } from "../ui/cn";
import { assetFileName, assetMediaSrc } from "./asset-media";
import {
  getCachedVideoThumbnail,
  loadVideoThumbnail
} from "./video-thumbnail";

/**
 * Lazy thumbnails for asset grids. They load once scrolled near the closest
 * `[data-picker-scroll]` ancestor (or the viewport).
 */

export function PickerImage({
  asset,
  className = "h-36"
}: {
  asset: Asset;
  className?: string;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const root = node.closest("[data-picker-scroll]");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
        }
      },
      {
        root: root instanceof Element ? root : null,
        rootMargin: "120px"
      }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={cn("flex items-center justify-center overflow-hidden rounded-md bg-app", className)}
    >
      {visible ? (
        <img
          src={assetMediaSrc(asset.id)}
          alt={asset.category}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="h-full w-full animate-pulse bg-elevated" />
      )}
    </div>
  );
}

export function PickerVideo({
  asset,
  playing,
  onTogglePlay,
  className = "h-36"
}: {
  asset: Asset;
  playing: boolean;
  onTogglePlay: () => void;
  className?: string;
}): React.ReactElement {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [thumbnail, setThumbnail] = useState(
    () => getCachedVideoThumbnail(asset.id)
  );
  const [thumbnailFailed, setThumbnailFailed] = useState(false);

  useEffect(() => {
    const node = boxRef.current;
    if (!node) {
      return;
    }
    const root = node.closest("[data-picker-scroll]");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
        }
      },
      {
        root: root instanceof Element ? root : null,
        rootMargin: "160px"
      }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || playing || thumbnail) {
      return;
    }
    let cancelled = false;
    void loadVideoThumbnail(asset.id).then((source) => {
      if (cancelled) {
        return;
      }
      if (source) {
        setThumbnail(source);
        return;
      }
      setThumbnailFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [asset.id, playing, thumbnail, visible]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playing) {
      return;
    }
    const play = (): void => {
      void video.play().catch(() => undefined);
    };
    if (video.readyState >= 2) {
      play();
      return;
    }
    video.addEventListener("canplay", play, { once: true });
    return () => video.removeEventListener("canplay", play);
  }, [playing]);

  return (
    <div
      ref={boxRef}
      className={cn("relative flex items-center justify-center overflow-hidden rounded-md bg-app", className)}
    >
      {playing ? (
        <video
          ref={videoRef}
          src={assetMediaSrc(asset.id)}
          poster={thumbnail}
          playsInline
          crossOrigin="anonymous"
          preload="auto"
          className="h-full w-full object-contain"
          onEnded={onTogglePlay}
        />
      ) : thumbnail ? (
        <img
          src={thumbnail}
          alt={asset.category}
          className="h-full w-full object-contain"
        />
      ) : thumbnailFailed ? (
        <video
          src={assetMediaSrc(asset.id)}
          muted
          playsInline
          crossOrigin="anonymous"
          preload="metadata"
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="h-full w-full animate-pulse bg-elevated" />
      )}
      <button
        type="button"
        onClick={onTogglePlay}
        className="absolute bottom-2 right-2 rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-white"
      >
        {playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}

export function PickerAudio({
  asset,
  playing,
  onTogglePlay,
  className = "h-24"
}: {
  asset: Asset;
  playing: boolean;
  onTogglePlay: () => void;
  className?: string;
}): React.ReactElement {
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playing) {
      return;
    }
    const play = (): void => {
      void audio.play().catch(() => undefined);
    };
    if (audio.readyState >= 2) {
      play();
      return;
    }
    audio.addEventListener("canplay", play, { once: true });
    return () => audio.removeEventListener("canplay", play);
  }, [playing]);

  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden rounded-md bg-app", className)}>
      {playing && (
        <audio
          ref={audioRef}
          src={assetMediaSrc(asset.id)}
          preload="auto"
          onEnded={onTogglePlay}
        />
      )}
      <p className="px-3 text-center text-[11px] leading-4 text-ink-2">
        {assetFileName(asset.file)}
      </p>
      <button
        type="button"
        onClick={onTogglePlay}
        className="absolute bottom-2 right-2 rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-white"
      >
        {playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}
