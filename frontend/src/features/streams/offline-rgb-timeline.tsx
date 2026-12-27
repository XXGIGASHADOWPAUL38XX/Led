import { useCallback, useMemo, useRef } from "react";
import type { ArrayValue } from "@/api/protocol";
import { formatTime } from "@/features/player/format-time";
import { rgbStripGradient } from "@/lib/rgb-strip";
import type { OfflineFramePreview, PlaybackTiming, TrackClock } from "./offline-port-data";
import { OfflineViewportScroll } from "./offline-viewport";
import { useOfflineViewport } from "./use-offline-viewport";

export function OfflineRgbTimeline({
  preview,
  title,
  clock,
  timing,
}: {
  preview: OfflineFramePreview & { value: ArrayValue };
  title: string;
  clock?: TrackClock;
  timing?: PlaybackTiming;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { count, stride, value } = preview;
  const rows = value.shape[0];
  const edge = useCallback(
    (index: number) => {
      if (timing?.kind === "indexed") return timing.edgesMs[index];
      const frame = Math.min(count, index * stride);
      return timing ? timing.originMs + (frame / stride) * timing.hopMs : frame;
    },
    [timing, count, stride],
  );
  const viewport = useOfflineViewport(ref, rows, 2, true, clock, timing);
  const { first, end, cursor, interactive } = viewport;
  const startTime = edge(first);
  const endTime = edge(end);
  const background = useMemo(
    () => rgbStripGradient(value.data, startTime, endTime, edge, first, end),
    [edge, first, end, startTime, endTime, value.data],
  );
  const index = Math.floor(cursor ?? 0);
  const time =
    cursor !== null && index >= first && index < end
      ? edge(index) + (cursor - index) * (edge(index + 1) - edge(index))
      : null;

  return (
    <figure className={interactive ? "nowheel" : undefined} onPointerLeave={viewport.resume}>
      <div className="space-y-1 px-2 pb-2">
        <div
          ref={ref}
          role="img"
          aria-label={`${title} across the track`}
          className={`relative h-8 rounded-sm ${interactive ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
          style={{ background }}
          {...viewport.dragProps}
        >
          {time !== null && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-foreground shadow-sm"
              style={{ left: `${((time - startTime) / (endTime - startTime)) * 100}%` }}
            />
          )}
        </div>
        <figcaption className="flex justify-between font-mono text-2xs text-muted-foreground">
          <span>{timing ? formatTime(startTime / 1000) : `Frame ${startTime + 1}`}</span>
          <span>{timing ? formatTime(endTime / 1000) : `Frame ${endTime}`}</span>
        </figcaption>
      </div>
      <OfflineViewportScroll title={title} viewport={viewport} />
    </figure>
  );
}
