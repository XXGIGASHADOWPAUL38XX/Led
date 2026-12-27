import { useEffect, useEffectEvent, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { PlaybackTiming, TrackClock } from "./offline-port-data";
import { useOfflinePlaybackIndex } from "./use-offline-playback-index";

const WINDOW_FRAMES = 1000;
const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

export function useOfflineViewport(
  ref: RefObject<HTMLElement | null>,
  length: number,
  minimumCount: number,
  overview: boolean,
  clock?: TrackClock,
  timing?: PlaybackTiming,
) {
  const drag = useRef<{ id: number; x: number; y: number; axis?: "x" | "y" } | null>(null);
  const [manualStart, setManualStart] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState<number | null>(null);
  const minimum = Math.min(length, minimumCount);
  const interactive = length > (overview ? minimum : WINDOW_FRAMES);
  const zoomCount = visibleCount ?? (overview ? length : WINDOW_FRAMES);
  const count = Math.min(length, Math.max(minimum, Math.round(zoomCount)));
  const lastStart = length - count;
  const playbackIndex = useOfflinePlaybackIndex(clock, timing);
  const cursor = playbackIndex === null ? null : clamp(playbackIndex, length);
  const first = Math.round(clamp(manualStart ?? (cursor === null ? 0 : cursor - (count - 1) / 2), lastStart));
  const end = first + count;

  function pan(pixels: number, width: number) {
    const offset = (pixels * count) / Math.max(1, width);
    if (offset && lastStart) {
      setManualStart((current) => clamp((current ?? first) + offset, lastStart));
    }
  }

  function zoom(pixels: number, anchor: number) {
    const next = Math.max(minimum, Math.min(length, zoomCount * Math.exp(pixels / 240)));
    if (next === zoomCount) return;
    if (manualStart !== null || cursor === null) {
      setManualStart(clamp((manualStart ?? first) + (zoomCount - next) * anchor, length - next));
    }
    setVisibleCount(next);
  }

  const scroll = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || (!event.deltaX && !event.deltaY)) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = ref.current!.getBoundingClientRect();
    const scale =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? rect.width
          : 1;
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      pan((event.deltaX || event.deltaY) * scale, rect.width);
    } else {
      zoom(event.deltaY * scale, clamp((event.clientX - rect.left) / rect.width, 1));
    }
  });
  useEffect(() => {
    const element = ref.current;
    if (!element || !interactive) return;
    const onWheel = (event: WheelEvent) => scroll(event);
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [interactive, ref]);

  function beginDrag(event: PointerEvent<Element>) {
    if (!interactive || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function moveDrag(event: PointerEvent<Element>) {
    const current = drag.current;
    if (current?.id !== event.pointerId) return;
    const dx = event.clientX - current.x,
      dy = event.clientY - current.y;
    if (!current.axis && Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
    current.axis ??= Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    const rect = event.currentTarget.getBoundingClientRect();
    if (current.axis === "x") pan(-dx, rect.width);
    else zoom(dy, clamp((event.clientX - rect.left) / rect.width, 1));
    current.x = event.clientX;
    current.y = event.clientY;
  }

  const resume = () => {
    if (clock && timing) setManualStart(null);
  };
  return {
    first,
    end,
    cursor,
    lastStart,
    interactive,
    resume,
    scrollTo: setManualStart,
    dragProps: {
      onPointerDown: beginDrag,
      onPointerMove: moveDrag,
      onLostPointerCapture: () => {
        drag.current = null;
      },
    },
  };
}
