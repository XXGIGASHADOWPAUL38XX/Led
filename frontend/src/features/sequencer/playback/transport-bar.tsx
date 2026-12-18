import { useState } from "react";
import { Pause, Play, Square, SkipBack, SkipForward } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { useSequencer, useShowProject, useShowStatus, useShowTransport } from "../sequencer-context";
import { ShowSeekControl, type SeekRange } from "./show-seek-control";

export function TransportBar({ compact = false, seekRange }: { compact?: boolean; seekRange?: SeekRange }) {
  const store = useSequencer(),
    project = useShowProject(),
    transport = useShowTransport(),
    status = useShowStatus();
  const [volume, setVolume] = useState<number | null>(null);
  const disabled = status.disabled || !transport?.durationMs;
  const trackId = transport?.occurrenceId ?? project?.tracks[0]?.id;
  const analysis = trackId ? transport?.offlineTracks?.[trackId] : undefined;
  const playBlock =
    transport?.offlineError ||
    (analysis?.state === "pending"
      ? "Offline analysis is preparing"
      : analysis?.state === "error"
        ? analysis.error || "Offline analysis failed"
        : "");
  return (
    <section
      aria-label="Show transport"
      className={`flex flex-wrap items-center gap-2 ${compact ? "min-w-0 flex-1" : "border-t border-border bg-card px-3 py-2"}`}
    >
      <IconButton
        label={transport?.playing ? "Pause show" : "Play show"}
        disabled={disabled || (!transport?.playing && Boolean(playBlock))}
        onClick={() => {
          void store.control(transport?.playing ? "pause" : "play");
        }}
      >
        {transport?.playing ? <Pause /> : <Play />}
      </IconButton>
      <IconButton
        label="Stop show"
        disabled={disabled}
        onClick={() => {
          void store.control("stop");
        }}
      >
        <Square />
      </IconButton>
      {!compact && (
        <IconButton
          label="Seek backward 5 seconds"
          disabled={disabled}
          onClick={() => {
            void store.control("seek", { positionMs: Math.max(0, store.position() - 5000) });
          }}
        >
          <SkipBack />
        </IconButton>
      )}
      {playBlock && !transport?.playing && (
        <p role="status" className="text-xs text-muted-foreground">
          {playBlock}
        </p>
      )}
      {!compact && (
        <IconButton
          label="Seek forward 5 seconds"
          disabled={disabled}
          onClick={() => {
            void store.control("seek", { positionMs: Math.min(transport?.durationMs ?? 0, store.position() + 5000) });
          }}
        >
          <SkipForward />
        </IconButton>
      )}
      <ShowSeekControl key={seekRange?.startMs} range={seekRange} />
      {!compact && (
        <div className="ml-2 w-28">
          <Slider
            thumbs={[{ "aria-label": "Show volume" }]}
            min={0}
            max={1}
            step={0.01}
            value={[volume ?? transport?.volume ?? 1]}
            onValueChange={([value]) => setVolume(value)}
            onValueCommit={async ([value]) => {
              await store.control("volume", { volume: value });
              setVolume(null);
            }}
            onPointerCancel={() => setVolume(null)}
            disabled={status.disabled}
          />
        </div>
      )}
      {transport?.error && (
        <p role="alert" className="text-destructive w-full text-xs">
          {transport.error}
        </p>
      )}
    </section>
  );
}
