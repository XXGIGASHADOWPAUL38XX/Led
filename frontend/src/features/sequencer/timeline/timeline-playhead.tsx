import { useCallback, useRef } from "react";
import { TimelineScale } from "../models/timeline-scale";
import { usePlaybackClock } from "../playback/use-playback-clock";

export function TimelinePlayhead({ scale }: { scale: TimelineScale }) {
  const line = useRef<HTMLDivElement>(null);
  usePlaybackClock(
    useCallback(
      (position) => {
        if (line.current) line.current.style.transform = `translateX(${scale.x(position)}px)`;
      },
      [scale],
    ),
  );
  return (
    <div
      ref={line}
      aria-hidden="true"
      data-playhead
      className="pointer-events-none absolute inset-y-0 z-20 w-px bg-rose-300/80"
      style={{ left: "var(--sequencer-sidebar-width)" }}
    >
      <div className="-ml-[2.5px] h-1.5 w-1.5 rounded-b-sm bg-rose-300" />
    </div>
  );
}
