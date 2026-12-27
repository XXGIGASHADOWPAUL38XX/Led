import { useEffect, useMemo, useRef } from "react";
import type { ArrayValue } from "@/api/protocol";
import { formatTime } from "@/features/player/format-time";
import { palette } from "./canvas-renderer";
import type { TrackClock } from "./offline-port-data";
import { OfflineViewportScroll } from "./offline-viewport";
import { useOfflineViewport } from "./use-offline-viewport";

type Hit = { start: number; end: number; strength: number };
const ROW_HEIGHT = 18;

function patternLanes(value: ArrayValue) {
  const lanes = new Map<number, Hit[]>();
  for (let index = 0; index < value.data.length; index += 4) {
    const pattern = Number(value.data[index]);
    const hit = {
      start: Number(value.data[index + 1]),
      end: Number(value.data[index + 2]),
      strength: Number(value.data[index + 3]),
    };
    const lane = lanes.get(pattern);
    if (lane) lane.push(hit);
    else lanes.set(pattern, [hit]);
  }
  return [...lanes];
}

export function OfflineSequenceGrid({
  value,
  frames,
  hopMs,
  title,
  clock,
}: {
  value: ArrayValue;
  frames: number;
  hopMs: number;
  title: string;
  clock?: TrackClock;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const lanes = useMemo(() => patternLanes(value), [value]);
  const timing = useMemo(() => ({ kind: "uniform" as const, hopMs, originMs: 0 }), [hopMs]);
  const viewport = useOfflineViewport(surface, frames, 5, true, clock, timing);
  const { first, end, cursor, interactive } = viewport;
  const span = end - first;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || span <= 0) return;
    let frame = 0;
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const x = (index: number) => ((index - first) / span) * width;
      const tickMs = Math.max(100, 2 ** Math.ceil(Math.log2(((span * hopMs) / width) * 46)));
      context.fillStyle = "rgba(255,255,255,.1)";
      for (let tick = Math.ceil((first * hopMs) / tickMs) * tickMs; tick < end * hopMs; tick += tickMs) {
        context.fillRect(x(tick / hopMs), 0, 1, height);
      }
      lanes.forEach(([pattern, hits], row) => {
        context.fillStyle = "rgba(255,255,255,.08)";
        context.fillRect(0, (row + 1) * ROW_HEIGHT - 1, width, 1);
        context.fillStyle = palette[(pattern - 1) % palette.length];
        for (const hit of hits) {
          if (hit.end <= first) continue;
          if (hit.start >= end) break;
          const left = x(Math.max(first, hit.start));
          const right = x(Math.min(end, hit.end));
          context.globalAlpha = 0.2 + 0.8 * hit.strength;
          context.fillRect(left, row * ROW_HEIGHT + 3, Math.max(1, right - left), ROW_HEIGHT - 6);
        }
        context.globalAlpha = 1;
      });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(element);
    schedule();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [lanes, first, end, span, hopMs]);

  return (
    <figure className={interactive ? "nowheel" : undefined} onPointerLeave={viewport.resume}>
      <div className="flex items-start px-2">
        <div className="shrink-0 pr-2 font-mono text-2xs text-muted-foreground">
          {lanes.map(([id, hits]) => (
            <div
              key={id}
              style={{ height: ROW_HEIGHT }}
              className="flex items-center"
              title={`${hits[0].end - hits[0].start} frames per hit · ${hits.length} hits`}
            >
              Pattern {id}
            </div>
          ))}
        </div>
        <div
          ref={surface}
          className={`relative min-w-0 flex-1 overflow-hidden rounded-sm bg-white/[0.03] ${interactive ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
          {...viewport.dragProps}
        >
          <canvas
            ref={canvas}
            role="img"
            aria-label={`${title}, ${lanes.length} patterns across the track`}
            className="block w-full"
            style={{ height: lanes.length * ROW_HEIGHT }}
          />
          {cursor !== null && cursor >= first && cursor < end && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-foreground"
              style={{ left: `${((cursor - first) / span) * 100}%` }}
            />
          )}
        </div>
      </div>
      <figcaption className="flex justify-between px-2 py-1 font-mono text-2xs text-muted-foreground">
        <span>{formatTime((first * hopMs) / 1000)}</span>
        <span>
          {lanes.length} patterns · {value.shape[0]} hits
        </span>
        <span>{formatTime((end * hopMs) / 1000)}</span>
      </figcaption>
      <OfflineViewportScroll title={title} viewport={viewport} />
    </figure>
  );
}
