import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
import type { ArrayValue } from "@/api/protocol";
import type { ViewSettings } from "@/api/template";
import { drawStream, palette } from "./canvas-renderer";
import type { PlaybackTiming, TrackClock } from "./offline-port-data";
import { useOfflinePlaybackIndex } from "./use-offline-playback-index";
import { MIN_SEGMENT_WIDTH } from "@/lib/segment-visibility";

const WINDOW_FRAMES = 1000;
const MIN_FRAMES = 100;
const MIN_INDEXED_POINTS = 2;
const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

export type SegmentSpans = {
  boundaries: ArrayValue["data"];
  count: number;
  stride: number;
};

function drawSegmentSpans(
  ctx: CanvasRenderingContext2D,
  segments: SegmentSpans,
  first: number,
  end: number,
  left: number,
  top: number,
  width: number,
  height: number,
) {
  const { boundaries, stride } = segments;
  const start = first * stride;
  const samples = Math.max(1, (end - first - 1) * stride);
  let low = 1;
  let high = boundaries.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (Number(boundaries[middle]) <= start) low = middle + 1;
    else high = middle;
  }
  ctx.save();
  ctx.globalAlpha = 0.2;
  for (let index = low; index < boundaries.length; index++) {
    const from = (Number(boundaries[index - 1]) - start) / samples;
    if (from >= 1) break;
    const to = clamp((Number(boundaries[index]) - start) / samples, 1);
    const offset = clamp(from, 1);
    const segmentWidth = (to - offset) * width;
    if (segmentWidth < MIN_SEGMENT_WIDTH) continue;
    ctx.fillStyle = palette[(index - 1) % palette.length];
    ctx.fillRect(left + offset * width, top, segmentWidth, height);
  }
  ctx.restore();
}

function visibleLines(value: ArrayValue, width: number, first: number, end: number, rowStart: number, rows: number) {
  const size = end - first;
  const stride = value.shape.at(-1)!;
  const buckets = Math.floor(Math.max(2, width - 36) / 2);
  if (rows === 1 && size <= buckets * 2) {
    return { ...value, shape: [size], data: value.data.subarray(rowStart * stride + first, rowStart * stride + end) };
  }
  const decimate = size > buckets * 2;
  const pointsPerRow = decimate ? buckets * 2 : size;
  const points = new Float64Array(rows * pointsPerRow);
  for (let row = 0; row < rows; row++) {
    const source = (rowStart + row) * stride + first;
    const target = row * pointsPerRow;
    if (!decimate) {
      for (let index = 0; index < size; index++) points[target + index] = Number(value.data[source + index]);
      continue;
    }
    for (let bucket = 0; bucket < buckets; bucket++) {
      const start = source + Math.floor((bucket * size) / buckets);
      const stop = source + Math.floor(((bucket + 1) * size) / buckets);
      let min = Infinity,
        max = -Infinity,
        minIndex = start,
        maxIndex = start;
      for (let index = start; index < stop; index++) {
        const sample = Number(value.data[index]);
        if (sample < min) {
          min = sample;
          minIndex = index;
        }
        if (sample > max) {
          max = sample;
          maxIndex = index;
        }
      }
      points[target + 2 * bucket] = minIndex <= maxIndex ? min : max;
      points[target + 2 * bucket + 1] = minIndex <= maxIndex ? max : min;
    }
  }
  return { dtype: "<f8", shape: [rows, pointsPerRow], data: points };
}

export function ArrayLineCanvas({
  value,
  title,
  settings,
  clock,
  timing,
  seriesOffset,
  seriesCount,
  segments,
}: {
  value: ArrayValue;
  title: string;
  settings: ViewSettings;
  clock?: TrackClock;
  timing?: PlaybackTiming;
  seriesOffset: number;
  seriesCount: number;
  segments?: SegmentSpans;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; axis?: "x" | "y" } | null>(null);
  const pending = useRef<{
    width: number;
    first: number;
    end: number;
    value: ArrayValue;
    offset: number;
    rows: number;
    lines: ArrayValue;
  } | null>(null);
  const [manualStart, setManualStart] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState<number | null>(null);
  const length = value.shape.at(-1)!;
  const indexed = timing?.kind === "indexed";
  const minimum = Math.min(length, indexed ? MIN_INDEXED_POINTS : MIN_FRAMES);
  const overview = indexed || Boolean(segments);
  const interactive = length > (overview ? minimum : WINDOW_FRAMES);
  const zoomCount = visibleCount ?? (overview ? length : WINDOW_FRAMES);
  const count = Math.min(length, Math.max(minimum, Math.round(zoomCount)));
  const lastStart = length - count;
  const playbackIndex = useOfflinePlaybackIndex(clock, timing);
  const cursor = playbackIndex === null ? null : clamp(playbackIndex, length - 1);
  const first = Math.round(clamp(manualStart ?? (cursor === null ? 0 : cursor - (count - 1) / 2), lastStart));
  const end = first + count;
  const fraction = cursor === null ? undefined : (cursor - first) / Math.max(1, count - 1);
  const indexLabel = indexed || segments ? "Index" : "Frame";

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
    const canvas = ref.current;
    if (!canvas || !interactive) return;
    const onWheel = (event: WheelEvent) => scroll(event);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [interactive]);

  function beginDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (!interactive || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function moveDrag(event: PointerEvent<HTMLCanvasElement>) {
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

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    let frame = 0;
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      const pixelsWide = Math.round(width * ratio);
      const pixelsHigh = Math.round(height * ratio);
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const last = pending.current;
      if (
        !last ||
        last.value !== value ||
        last.width !== width ||
        last.first !== first ||
        last.end !== end ||
        last.offset !== seriesOffset ||
        last.rows !== seriesCount
      ) {
        pending.current = {
          value,
          width,
          first,
          end,
          offset: seriesOffset,
          rows: seriesCount,
          lines: visibleLines(value, width, first, end, seriesOffset, seriesCount),
        };
      }
      drawStream(
        context,
        width,
        height,
        pending.current!.lines,
        null,
        { kind: "history" },
        settings,
        [],
        seriesOffset,
        fraction,
        segments
          ? (left, top, width, height) => drawSegmentSpans(context, segments, first, end, left, top, width, height)
          : undefined,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(canvas);
    schedule();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, settings, first, end, fraction, seriesOffset, seriesCount, segments]);

  const resume = () => {
    if (clock && timing) setManualStart(null);
  };
  return (
    <div className={interactive ? "nowheel" : undefined} onPointerLeave={resume}>
      <canvas
        ref={ref}
        role="img"
        aria-label={title}
        className={`block h-36 w-full ${interactive ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      />
      <div className="flex justify-between px-3 pb-2 font-mono text-[9px] text-muted-foreground">
        <span>
          {indexLabel} {(first * (segments?.stride ?? 1)).toLocaleString()}
        </span>
        <span>
          {indexLabel} {Math.min((end - 1) * (segments?.stride ?? 1), (segments?.count ?? length) - 1).toLocaleString()}
        </span>
      </div>
      {interactive && lastStart > 0 && (
        <div className="px-3 pb-2">
          <input
            type="range"
            min={0}
            max={lastStart}
            step={1}
            value={first}
            className="w-full accent-primary"
            aria-label={`Scroll ${title}`}
            onChange={(event) => setManualStart(event.currentTarget.valueAsNumber)}
            onBlur={resume}
          />
        </div>
      )}
    </div>
  );
}
