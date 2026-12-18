import { MIN_SEGMENT_WIDTH } from "@/lib/segment-visibility";
import type { TimelineScale } from "../models/timeline-scale";

export type TimeRange = { startMs: number; endMs: number };
export type TimeViewport = { firstMs: number; lastMs: number };

function lowerBound(sorted: readonly number[], target: number) {
  let left = 0;
  let right = sorted.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (sorted[middle] < target) left = middle + 1;
    else right = middle;
  }
  return left;
}

export function sectionAt(starts: readonly number[], durationMs: number, timeMs: number): TimeRange {
  const next = lowerBound(starts, timeMs);
  const index = starts[next] === timeMs ? next + 1 : next;
  return { startMs: starts[index - 1] ?? 0, endMs: starts[index] ?? durationMs };
}

export function visibleSections(
  starts: readonly number[],
  durationMs: number,
  view: TimeViewport,
  scale: TimelineScale,
) {
  const edges = [0, ...starts, durationMs];
  const visible: (TimeRange & { index: number })[] = [];
  for (let i = Math.max(0, lowerBound(edges, view.firstMs) - 1); i + 1 < edges.length && edges[i] <= view.lastMs; i++) {
    if (scale.x(edges[i + 1] - edges[i]) >= MIN_SEGMENT_WIDTH)
      visible.push({ startMs: edges[i], endMs: edges[i + 1], index: i });
  }
  return visible;
}

export function visibleMarkers(starts: readonly number[], view: TimeViewport, scale: TimelineScale) {
  const visible: number[] = [];
  for (let i = lowerBound(starts, view.firstMs); i < starts.length && starts[i] <= view.lastMs; i++) {
    const interval = i + 1 < starts.length ? starts[i + 1] - starts[i] : starts[i] - (starts[i - 1] ?? starts[i]);
    if (scale.x(interval) >= MIN_SEGMENT_WIDTH) visible.push(starts[i]);
  }
  return visible;
}

export function visibleQuarterBeats(beats: readonly number[], view: TimeViewport, scale: TimelineScale) {
  const visible: number[] = [];
  for (let i = Math.max(0, lowerBound(beats, view.firstMs) - 1); i + 1 < beats.length && beats[i] <= view.lastMs; i++) {
    const quarter = (beats[i + 1] - beats[i]) / 4;
    if (scale.x(quarter) < MIN_SEGMENT_WIDTH) continue;
    for (let part = 1; part < 4; part++) {
      const ms = beats[i] + part * quarter;
      if (ms >= view.firstMs && ms <= view.lastMs) visible.push(ms);
    }
  }
  return visible;
}

export function snapBoundary(
  bars: readonly number[],
  starts: readonly number[],
  durationMs: number,
  index: number,
  targetMs: number,
  step = 0,
) {
  const current = starts[index];
  const first = lowerBound(bars, (starts[index - 1] ?? 0) + 1);
  const last = lowerBound(bars, starts[index + 1] ?? durationMs) - 1;
  if (first > last) return current;
  const next = step ? lowerBound(bars, current) + step : lowerBound(bars, targetMs);
  const upper = Math.max(first, Math.min(last, next));
  if (step) return bars[upper];
  const lower = Math.max(first, Math.min(last, next - 1));
  return targetMs - bars[lower] >= bars[upper] - targetMs ? bars[upper] : bars[lower];
}

export function moveBoundary(starts: readonly number[], index: number, startMs: number) {
  return starts.map((value, i) => (i === index ? startMs : value));
}
