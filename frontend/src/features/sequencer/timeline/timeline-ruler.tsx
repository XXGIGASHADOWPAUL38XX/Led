import { Button } from "@/components/ui/button";
import { formatTime } from "@/features/player/format-time";
import { TimelineScale } from "../models/timeline-scale";
import { useSequencer } from "../sequencer-context";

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
  const first = Math.max(0, Math.floor(scale.time(left) / scale.tickMs));
  const count = Math.ceil(scale.time(width) / scale.tickMs) + 2;
  return (
    <div aria-label="Timeline ruler" className="relative h-9 border-b border-border bg-card">
      {Array.from({ length: count }, (_, index) => (first + index) * scale.tickMs)
        .filter((time) => time <= duration)
        .map((time) => (
          <Button
            variant="ghost"
            key={time}
            aria-label={`Seek to ${formatTime(time / 1000)}`}
            onClick={() => {
              void store.control("seek", { positionMs: time });
            }}
            className="absolute inset-y-0 justify-start rounded-none border-l border-border px-1 text-2xs text-muted-foreground"
            style={{ left: scale.x(time) }}
          >
            {formatTime(time / 1000)}
          </Button>
        ))}
    </div>
  );
}
