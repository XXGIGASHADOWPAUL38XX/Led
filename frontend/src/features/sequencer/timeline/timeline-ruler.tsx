import { useCallback, useRef, type PointerEvent } from "react";
import { formatTime } from "@/features/player/format-time";
import { TimelineScale } from "../models/timeline-scale";
import { usePlaybackClock } from "../playback/use-playback-clock";
import { useSequencer, useShowStatus } from "../sequencer-context";

export function TimelineRuler({
  scale,
  duration,
  left,
  width,
  onScrub,
}: {
  scale: TimelineScale;
  duration: number;
  left: number;
  width: number;
  onScrub: (position: number | null) => void;
}) {
  const store = useSequencer();
  const { disabled } = useShowStatus();
  const ruler = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const draft = useRef<number | null>(null);
  const pending = useRef(false);
  const end = Math.max(0, duration - 1);
  const first = Math.max(0, Math.floor(scale.time(left) / scale.tickMs));
  const count = Math.ceil(scale.time(width) / scale.tickMs) + 2;
  const draw = useCallback(
    (position: number) => {
      const time = Math.max(0, Math.min(end, draft.current ?? position));
      ruler.current?.setAttribute("aria-valuenow", String(Math.round(time)));
      ruler.current?.setAttribute("aria-valuetext", formatTime(time / 1000));
    },
    [end],
  );
  usePlaybackClock(draw);

  function preview(position: number | null) {
    draft.current = position;
    onScrub(position);
    draw(store.position());
  }

  function pointerTime(event: PointerEvent<HTMLDivElement>) {
    const pixel = event.clientX - event.currentTarget.getBoundingClientRect().left;
    return Math.max(0, Math.min(end, scale.time(Math.max(left, Math.min(left + width, pixel)))));
  }

  async function playAt(positionMs: number) {
    if (pending.current) return;
    pending.current = true;
    const roomId = store.roomId;
    preview(positionMs);
    try {
      if ((await store.control("seek", { positionMs })) && store.roomId === roomId && !store.transport?.playing) {
        await store.control("play");
      }
    } finally {
      pending.current = false;
      preview(null);
    }
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    preview(null);
  }

  return (
    <div
      ref={ruler}
      data-timeline-ruler
      role="slider"
      tabIndex={disabled || !duration ? -1 : 0}
      aria-label="Timeline ruler"
      aria-disabled={disabled || !duration}
      aria-valuemin={0}
      aria-valuemax={end}
      aria-valuenow={0}
      onPointerDown={(event) => {
        if (disabled || !duration || pending.current || pointer.current !== null || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        preview(pointerTime(event));
      }}
      onPointerMove={(event) => {
        if (pointer.current === event.pointerId) preview(pointerTime(event));
      }}
      onPointerUp={(event) => {
        if (pointer.current !== event.pointerId) return;
        pointer.current = null;
        void playAt(pointerTime(event));
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(event) => {
        if (disabled || !duration || pointer.current !== null) return;
        const position = store.position();
        const key = event.key;
        if (!["Home", "End", "ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Enter", " "].includes(key)) return;
        event.preventDefault();
        event.stopPropagation();
        const time =
          key === "Home"
            ? 0
            : key === "End"
              ? end
              : key === "Enter" || key === " "
                ? position
                : position + (key === "ArrowLeft" || key === "ArrowDown" ? -1000 : 1000);
        void playAt(Math.max(0, Math.min(end, time)));
      }}
      className="relative h-9 touch-none overflow-hidden border-b border-white/[0.08] bg-card outline-none select-none aria-disabled:cursor-default"
    >
      {Array.from({ length: count }, (_, index) => (first + index) * scale.tickMs)
        .filter((time) => time < duration)
        .map((time) => (
          <span
            aria-hidden="true"
            key={time}
            className="pointer-events-none absolute inset-y-0 truncate px-1.5 pt-1.5 font-mono text-2xs text-foreground/60 tabular-nums before:absolute before:bottom-0 before:left-0 before:h-2 before:w-px before:bg-white/18"
            style={{ left: scale.x(time), width: scale.x(Math.min(scale.tickMs, duration - time)) }}
          >
            {formatTime(time / 1000)}
          </span>
        ))}
    </div>
  );
}
