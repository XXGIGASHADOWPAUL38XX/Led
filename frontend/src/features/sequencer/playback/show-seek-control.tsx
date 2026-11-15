import { useCallback, useRef, useState } from "react";
import { Slider } from "@/components/ui/slider";
import { formatTime } from "@/features/player/format-time";
import { useSequencer, useShowStatus, useShowTransport } from "../sequencer-context";
import { usePlaybackClock } from "./use-playback-clock";

/** Pointer drafts stay local; release sends one seek to the authoritative clock. */
export function ShowSeekControl() {
  const store = useSequencer(),
    transport = useShowTransport(),
    status = useShowStatus();
  const [draft, setDraft] = useState<number | null>(null);
  const position = useRef<number | null>(null),
    cancelled = useRef(false),
    pending = useRef(false);
  const time = useRef<HTMLOutputElement>(null);
  const duration = transport?.durationMs ?? 0;
  const draw = useCallback(
    (actual: number) => {
      if (time.current)
        time.current.textContent = `${formatTime((position.current ?? actual) / 1000)} / ${formatTime((store.transport?.durationMs ?? 0) / 1000)}`;
    },
    [store],
  );
  usePlaybackClock(draw);
  const preview = (value: number | null) => {
    position.current = value;
    setDraft(value);
    draw(store.position());
  };
  const cancel = () => {
    cancelled.current = true;
    preview(null);
  };
  async function commit(value: number) {
    if (cancelled.current || pending.current) return;
    pending.current = true;
    preview(value);
    try {
      await store.control("seek", { positionMs: value });
    } finally {
      pending.current = false;
      preview(null);
    }
  }
  return (
    <>
      <output ref={time} aria-label="Show timecode" className="min-w-36 font-mono text-xs text-muted-foreground">
        0:00 / 0:00
      </output>
      <Slider
        data-show-seek
        className="min-w-24 flex-1"
        min={0}
        max={Math.max(1, duration)}
        step={1}
        value={[Math.min(duration, draft ?? transport?.positionMs ?? 0)]}
        thumbs={[
          { "aria-label": "Show position", "aria-valuetext": formatTime((draft ?? transport?.positionMs ?? 0) / 1000) },
        ]}
        disabled={status.disabled || duration === 0}
        onPointerDownCapture={() => {
          cancelled.current = false;
        }}
        onValueChange={([value]) => {
          if (!cancelled.current) preview(value);
        }}
        onValueCommit={([value]) => {
          void commit(value);
        }}
        onPointerCancel={cancel}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancel();
            return;
          }
          if (
            !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(
              event.key,
            ) ||
            status.disabled ||
            !duration
          )
            return;
          event.preventDefault();
          cancelled.current = false;
          const delta = ["ArrowLeft", "ArrowDown", "PageDown"].includes(event.key) ? -1 : 1;
          const value =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? duration
                : Math.max(
                    0,
                    Math.min(duration, store.position() + delta * (event.key.startsWith("Page") ? 10_000 : 1000)),
                  );
          void commit(value);
        }}
      />
    </>
  );
}
