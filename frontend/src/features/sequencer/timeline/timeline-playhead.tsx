import { useCallback, useImperativeHandle, useRef, type Ref } from "react";
import { TimelineScale } from "../models/timeline-scale";
import { usePlaybackClock } from "../playback/use-playback-clock";
import { useSequencer } from "../sequencer-context";

export type PlayheadHandle = { preview: (position: number | null) => void };

export function TimelinePlayhead({
  ref,
  scale,
  scrollLeft,
  sidebar,
  width,
}: {
  ref: Ref<PlayheadHandle>;
  scale: TimelineScale;
  scrollLeft: number;
  sidebar: number;
  width: number;
}) {
  const store = useSequencer();
  const line = useRef<HTMLDivElement>(null);
  const draft = useRef<number | null>(null);
  const draw = useCallback(
    (position: number) => {
      if (!line.current) return;
      const x = scale.x(draft.current ?? position) - scrollLeft;
      line.current.style.visibility = x >= 0 && x < width ? "visible" : "hidden";
      line.current.style.transform = `translateX(${x}px)`;
    },
    [scale, scrollLeft, width],
  );
  usePlaybackClock(draw);
  useImperativeHandle(
    ref,
    () => ({
      preview: (value) => {
        draft.current = value;
        draw(store.position());
      },
    }),
    [draw, store],
  );
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-9 bottom-0 z-20 overflow-hidden"
      style={{ left: sidebar, width }}
    >
      <div ref={line} data-playhead className="invisible absolute inset-y-0 left-0 w-px bg-rose-300/80" />
    </div>
  );
}
