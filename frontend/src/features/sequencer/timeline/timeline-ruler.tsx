import { Button } from "@/components/ui/button";
import { formatTime } from "@/features/player/format-time";
import { TimelineScale } from "../models/timeline-scale";
import { useSequencer, useShowStatus } from "../sequencer-context";

export function TimelineRuler({
  scale,
  duration,
  left,
  width,
}: {
  scale: TimelineScale;
  duration: number;
  left: number;
  width: number;
}) {
  const store = useSequencer();
  const { disabled } = useShowStatus();
  const first = Math.max(0, Math.floor(scale.time(left) / scale.tickMs));
  const count = Math.ceil(scale.time(width) / scale.tickMs) + 2;
  async function playAt(time: number) {
    const roomId = store.roomId;
    const positionMs = Math.max(0, Math.min(duration - 1, time));
    if ((await store.control("seek", { positionMs })) && store.roomId === roomId && !store.transport?.playing) {
      await store.control("play");
    }
  }
  return (
    <div aria-label="Timeline ruler" className="relative h-9 border-b border-white/[0.08] bg-card">
      {Array.from({ length: count }, (_, index) => (first + index) * scale.tickMs)
        .filter((time) => time < duration)
        .map((time) => (
          <Button
            variant="ghost"
            key={time}
            aria-label={`Play from ${formatTime(time / 1000)}`}
            disabled={disabled}
            onClick={(event) => {
              const delta = event.detail ? event.clientX - event.currentTarget.getBoundingClientRect().left : 0;
              void playAt(time + scale.time(delta));
            }}
            className="absolute inset-y-0 items-start justify-start overflow-hidden rounded-none px-0 pt-1.5 font-mono text-2xs text-foreground/60 tabular-nums before:absolute before:bottom-0 before:left-0 before:h-2 before:w-px before:bg-white/18 hover:text-foreground"
            style={{ left: scale.x(time), width: scale.x(Math.min(scale.tickMs, duration - time)) }}
          >
            <span className="truncate px-1.5">{formatTime(time / 1000)}</span>
          </Button>
        ))}
    </div>
  );
}
