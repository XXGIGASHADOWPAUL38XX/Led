import { useMemo, useState, type PointerEvent } from "react";
import { Merge, MoveHorizontal, Scissors } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { formatTime } from "@/features/player/format-time";
import { isArrayValue } from "@/api/protocol";
import { averageRgb } from "@/lib/rgb-strip";
import type { TimelineScale } from "../models/timeline-scale";
import type { TrackTiming } from "@/api/sequencer";
import { FrameSpectrumBackground } from "./frame-spectrum-background";
import {
  moveBoundary,
  snapBoundary,
  visibleMarkers,
  visibleQuarterBeats,
  visibleSections,
  type TimeViewport,
} from "./music-grid";

const sectionBorders = ["border-violet-300/60", "border-teal-300/60", "border-amber-200/60"];
const editButton = "size-6 rounded-md p-0 text-foreground/75 hover:bg-white/10 hover:text-foreground [&_svg]:size-3";
const timeLabel = (timeMs: number) => formatTime(timeMs / 1000);

type Props = {
  bars: readonly number[];
  beats: readonly number[];
  spectrum: TrackTiming["spectrum"];
  starts: readonly number[];
  sectionsReady: boolean;
  offset: number;
  durationMs: number;
  scale: TimelineScale;
  view: TimeViewport;
  disabled: boolean;
  onChange: (starts: number[]) => void;
};

export function MusicGridLayer({
  bars,
  beats,
  spectrum,
  starts,
  sectionsReady,
  offset,
  durationMs,
  scale,
  view,
  disabled,
  onChange,
}: Props) {
  const [drag, setDrag] = useState<{ index: number; timeMs: number } | null>(null);
  const current = useMemo(() => (drag ? moveBoundary(starts, drag.index, drag.timeMs) : starts), [drag, starts]);
  const borderColors = useMemo(() => {
    if (!sectionsReady || !spectrum) return [];
    const { colors, hopMs } = spectrum;
    if (!isArrayValue(colors) || colors.shape[1] !== 3) return [];
    const edge = (index: number) => index * hopMs;
    return [0, ...current].map((start, index) => {
      const end = Math.min(current[index] ?? durationMs, edge(colors.shape[0]));
      if (end <= start) return undefined;
      const last = Math.min(colors.shape[0], Math.ceil(end / hopMs));
      const rgb = averageRgb(colors.data, start, end, edge, Math.floor(start / hopMs), last);
      return `rgb(${rgb} / 0.6)`;
    });
  }, [sectionsReady, spectrum, current, durationMs]);
  const x = (timeMs: number) => scale.x(offset + timeMs);
  const sectionViews = sectionsReady ? visibleSections(current, durationMs, view, scale) : [];
  const boundaries = new Set(sectionViews.flatMap(({ index }) => [index - 1, index]));
  if (drag) boundaries.add(drag.index);
  const sectionStarts = new Set(current);
  const allBars = new Set(bars);
  const barsInView = visibleMarkers(bars, view, scale);
  const beatsInView = visibleMarkers(beats, view, scale);
  const pointerTime = (event: PointerEvent<HTMLButtonElement>, index: number) => {
    const origin = event.currentTarget.closest("[data-music-grid]")!.getBoundingClientRect().left;
    const timeMs = scale.time(event.clientX - origin) - offset;
    return snapBoundary(bars, starts, durationMs, index, timeMs);
  };
  const update = (index: number, timeMs: number) => {
    if (timeMs !== starts[index]) onChange(moveBoundary(starts, index, timeMs));
  };

  return (
    <div data-music-grid className="pointer-events-none absolute inset-0" aria-label="Musical grid">
      {spectrum && <FrameSpectrumBackground {...{ spectrum, offset, durationMs, scale, view }} />}
      {sectionViews.map(({ startMs, endMs, index }) => (
        <div
          aria-hidden
          key={index}
          className={`absolute inset-y-1.5 rounded-md border ${sectionBorders[index % sectionBorders.length]}`}
          style={{ left: x(startMs), width: scale.x(endMs - startMs), borderColor: borderColors[index] }}
          data-section-start={startMs}
          data-section-end={endMs}
        />
      ))}
      {barsInView.map((timeMs) => (
        <div key={timeMs} style={{ left: x(timeMs) }} className="absolute inset-y-0" data-bar-start={timeMs}>
          <div aria-hidden className="absolute inset-y-[24%] border-l border-foreground/25" />
          {sectionsReady && !disabled && timeMs > 0 && !sectionStarts.has(timeMs) && (
            <div className="group/bar pointer-events-auto absolute top-0 -left-1 z-[11] h-3 w-2 hover:z-20">
              <IconButton
                size="inline"
                variant="ghost"
                label={`Split section at ${timeLabel(timeMs)}`}
                className={`${editButton} pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 border border-border bg-popover opacity-0 shadow-md group-hover/bar:pointer-events-auto group-hover/bar:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100`}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange([...starts, timeMs].sort((a, b) => a - b));
                }}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <Scissors />
              </IconButton>
            </div>
          )}
        </div>
      ))}
      {beatsInView
        .filter((timeMs) => !allBars.has(timeMs))
        .map((timeMs) => (
          <div
            aria-hidden
            key={timeMs}
            className="absolute inset-y-[33%] border-l border-dashed border-foreground/20"
            style={{ left: x(timeMs) }}
            data-beat-start={timeMs}
          />
        ))}
      {visibleQuarterBeats(beats, view, scale).map((timeMs) => (
        <div
          aria-hidden
          key={timeMs}
          className="absolute top-1/2 size-[2px] -translate-y-1/2 rounded-full bg-foreground/45"
          style={{ left: x(timeMs) }}
          data-quarter-beat={timeMs}
        />
      ))}
      {!disabled &&
        [...boundaries]
          .filter(
            (index) =>
              index >= 0 &&
              index < starts.length &&
              (drag?.index === index || (current[index] >= view.firstMs && current[index] <= view.lastMs)),
          )
          .map((index) => (
            <div
              key={index}
              style={{ left: x(current[index]) }}
              className="group/boundary pointer-events-auto absolute top-0 z-[12] h-3 w-2 -translate-x-1/2 hover:z-20"
              data-section-boundary={current[index]}
            >
              <div
                className={`absolute top-0 left-1/2 flex -translate-x-1/2 gap-0.5 rounded-lg border border-border bg-popover p-0.5 shadow-lg group-hover/boundary:pointer-events-auto group-hover/boundary:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 ${drag?.index === index ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}
              >
                <IconButton
                  size="inline"
                  variant="ghost"
                  label={`Move section boundary at ${timeLabel(starts[index])}`}
                  className={`${editButton} cursor-ew-resize touch-none`}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.focus();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setDrag({ index, timeMs: starts[index] });
                  }}
                  onPointerMove={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                      setDrag({ index, timeMs: pointerTime(event, index) });
                  }}
                  onPointerUp={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    update(index, pointerTime(event, index));
                    setDrag(null);
                  }}
                  onLostPointerCapture={() => setDrag(null)}
                  onDoubleClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
                    if (!step) return;
                    event.preventDefault();
                    event.stopPropagation();
                    update(index, snapBoundary(bars, starts, durationMs, index, starts[index], step));
                  }}
                >
                  <MoveHorizontal />
                </IconButton>
                <IconButton
                  size="inline"
                  variant="ghost"
                  className={editButton}
                  label={`Merge sections at ${timeLabel(starts[index])}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onChange(starts.filter((_, position) => position !== index));
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                >
                  <Merge />
                </IconButton>
              </div>
            </div>
          ))}
    </div>
  );
}
