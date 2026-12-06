"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { clipScaleFromCornerDrag } from "../../../src/timeline/clip-position";

type Corner = "nw" | "ne" | "sw" | "se";

const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
const HANDLE_PX = 10;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ResizeDrag {
  pointerId: number;
  startScale: number;
  centerX: number;
  centerY: number;
  originX: number;
  originY: number;
  scale: number;
}

function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  return (
    a?.left === b?.left &&
    a?.top === b?.top &&
    a?.width === b?.width &&
    a?.height === b?.height
  );
}

/**
 * Selection frame with four corner handles drawn over `getTarget()`.
 * Must be rendered inside `containerRef` (a positioned element). The box
 * follows the target every frame, so it tracks playback and animations.
 * Dragging a corner scales around the target's center.
 */
export function ResizeHandles({
  containerRef,
  boundsRef,
  getTarget,
  scale,
  zIndex = 30,
  onResizeStart,
  onResize,
  onResizeEnd
}: {
  containerRef: React.RefObject<HTMLElement | null>;
  /** Area the handles must stay inside (defaults to the container). */
  boundsRef?: React.RefObject<HTMLElement | null>;
  getTarget: () => HTMLElement | null;
  scale: number;
  zIndex?: number;
  onResizeStart?: () => void;
  onResize: (scale: number) => void;
  onResizeEnd?: (scale: number, changed: boolean) => void;
}): React.ReactElement | null {
  const [box, setBox] = useState<Box>();
  const boxRef = useRef<Box | undefined>(undefined);
  const dragRef = useRef<ResizeDrag | null>(null);
  const getTargetRef = useRef(getTarget);
  getTargetRef.current = getTarget;
  const boundsRefRef = useRef(boundsRef);
  boundsRefRef.current = boundsRef;

  useEffect(() => {
    let frame = 0;
    function measure(): void {
      const container = containerRef.current;
      const target = getTargetRef.current();
      let next: Box | undefined;
      if (container && target && !target.classList.contains("hidden")) {
        const outer = container.getBoundingClientRect();
        const bounds = (
          boundsRefRef.current?.current ?? container
        ).getBoundingClientRect();
        const rect = target.getBoundingClientRect();
        // Clamp to the visible area so corners stay reachable when the
        // clip is larger than it.
        const inset = HANDLE_PX / 2;
        const left = Math.max(rect.left, bounds.left + inset);
        const top = Math.max(rect.top, bounds.top + inset);
        const right = Math.min(rect.right, bounds.right - inset);
        const bottom = Math.min(rect.bottom, bounds.bottom - inset);
        if (right > left && bottom > top) {
          next = {
            left: Math.round(left - outer.left),
            top: Math.round(top - outer.top),
            width: Math.round(right - left),
            height: Math.round(bottom - top)
          };
        }
      }
      if (!sameBox(boxRef.current, next)) {
        boxRef.current = next;
        setBox(next);
      }
      frame = requestAnimationFrame(measure);
    }
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [containerRef]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) {
      return;
    }
    const target = getTargetRef.current();
    if (!target) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = target.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startScale: scale,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
      originX: event.clientX,
      originY: event.clientY,
      scale
    };
    onResizeStart?.();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) {
      return;
    }
    event.stopPropagation();
    const next = clipScaleFromCornerDrag({
      startScale: current.startScale,
      centerX: current.centerX,
      centerY: current.centerY,
      originX: current.originX,
      originY: current.originY,
      clientX: event.clientX,
      clientY: event.clientY
    });
    if (next !== current.scale) {
      current.scale = next;
      onResize(next);
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) {
      return;
    }
    event.stopPropagation();
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onResizeEnd?.(current.scale, current.scale !== current.startScale);
  }

  if (!box) {
    return null;
  }

  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        border: "1px solid rgba(255,255,255,0.85)",
        boxShadow: "0 0 0 1px rgba(0,0,0,0.35)",
        pointerEvents: "none",
        zIndex
      }}
    >
      {CORNERS.map((corner) => (
        <div
          key={corner}
          data-resize-corner={corner}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={(event) => event.stopPropagation()}
          style={{
            position: "absolute",
            width: HANDLE_PX,
            height: HANDLE_PX,
            left: corner.endsWith("w") ? -HANDLE_PX / 2 : undefined,
            right: corner.endsWith("e") ? -HANDLE_PX / 2 : undefined,
            top: corner.startsWith("n") ? -HANDLE_PX / 2 : undefined,
            bottom: corner.startsWith("s") ? -HANDLE_PX / 2 : undefined,
            borderRadius: 2,
            background: "#fff",
            border: "1px solid rgba(0,0,0,0.5)",
            cursor:
              corner === "nw" || corner === "se"
                ? "nwse-resize"
                : "nesw-resize",
            pointerEvents: "auto",
            touchAction: "none"
          }}
        />
      ))}
    </div>
  );
}
