import { useEffect, useRef } from "react";
import type { ArrayValue } from "@/api/protocol";
import type { ViewSettings } from "@/api/template";
import { drawStream, palette } from "./canvas-renderer";
import type { PlaybackTiming, TrackClock } from "./offline-port-data";
import { OfflineViewportScroll } from "./offline-viewport";
import { useOfflineViewport } from "./use-offline-viewport";
import { MIN_SEGMENT_WIDTH } from "@/lib/segment-visibility";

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
  const pending = useRef<{
    width: number;
    first: number;
    end: number;
    value: ArrayValue;
    offset: number;
    rows: number;
    lines: ArrayValue;
  } | null>(null);
  const length = value.shape.at(-1)!;
  const indexed = timing?.kind === "indexed";
  const viewport = useOfflineViewport(
    ref,
    length,
    indexed ? MIN_INDEXED_POINTS : MIN_FRAMES,
    indexed || Boolean(segments),
    clock,
    timing,
  );
  const { first, end, cursor, interactive } = viewport;
  const fraction = cursor === null ? undefined : (Math.min(cursor, length - 1) - first) / Math.max(1, end - first - 1);
  const indexLabel = indexed || segments ? "Index" : "Frame";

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

  return (
    <div className={interactive ? "nowheel" : undefined} onPointerLeave={viewport.resume}>
      <canvas
        ref={ref}
        role="img"
        aria-label={title}
        className={`block h-36 w-full ${interactive ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
        {...viewport.dragProps}
      />
      <div className="flex justify-between px-3 pb-2 font-mono text-[9px] text-muted-foreground">
        <span>
          {indexLabel} {(first * (segments?.stride ?? 1)).toLocaleString()}
        </span>
        <span>
          {indexLabel} {Math.min((end - 1) * (segments?.stride ?? 1), (segments?.count ?? length) - 1).toLocaleString()}
        </span>
      </div>
      <OfflineViewportScroll title={title} viewport={viewport} />
    </div>
  );
}
