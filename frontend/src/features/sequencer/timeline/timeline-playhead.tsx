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
      className="bg-destructive pointer-events-none absolute inset-y-0 z-20 w-px"
      style={{ left: "var(--sequencer-sidebar-width)" }}
    >
      <div className="bg-destructive -ml-1 size-2 rotate-45" />
    </div>
  );
}
