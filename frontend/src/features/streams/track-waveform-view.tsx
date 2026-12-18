import { useContext, useEffect, useRef, useSyncExternalStore } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { useBackend } from "@/api/backend-context";
import { useViewSettings } from "@/api/hooks";
import { viewKey } from "@/api/template";
import { IconButton } from "@/components/ui/icon-button";
import { DataElement } from "../nodes/elements";
import { formatTime } from "../player/format-time";
import { OfflineTimelineContext, OfflineTrackWaveformContext, type TrackWaveform } from "./offline-port-data";

const noSubscription = () => () => {};
const noPosition = () => null;

function Waveform({ waveform, label }: { waveform: TrackWaveform; label: string }) {
  const { peaks, durationMs } = waveform;
  const canvas = useRef<HTMLCanvasElement>(null);
  const clock = useContext(OfflineTimelineContext)?.clock;
  const elapsed = useSyncExternalStore(clock?.subscribe ?? noSubscription, clock?.position ?? noPosition);
  const progress = elapsed === null ? 0 : Math.min(1, Math.max(0, elapsed / durationMs));

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const bins = Math.min(peaks.length, Math.max(1, Math.floor(width / 3)));
      const spacing = width / bins;
      ctx.fillStyle = getComputedStyle(element).color;
      for (let index = 0; index < bins; index++) {
        const start = Math.floor((index * peaks.length) / bins);
        const end = Math.floor(((index + 1) * peaks.length) / bins);
        let peak = 0;
        for (let sample = start; sample < end; sample++) peak = Math.max(peak, peaks[sample]);
        const bar = Math.max(1, Math.min(1, peak) * (height - 4));
        ctx.fillRect(index * spacing, (height - bar) / 2, Math.max(1, spacing - 1), bar);
      }
    };
    const resize = new ResizeObserver(draw);
    resize.observe(element);
    draw();
    return () => resize.disconnect();
  }, [peaks]);

  return (
    <figure className="space-y-1 px-2 pb-2">
      <div className="relative">
        <canvas ref={canvas} role="img" aria-label={`${label} waveform`} className="h-16 w-full text-primary" />
        {elapsed !== null && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 w-px bg-foreground"
            style={{ left: `${100 * progress}%` }}
          />
        )}
      </div>
      <figcaption className="flex justify-between font-mono text-2xs text-muted-foreground">
        <span>{formatTime((elapsed ?? 0) / 1000)}</span>
        <span>{formatTime(durationMs / 1000)}</span>
      </figcaption>
    </figure>
  );
}

export function TrackWaveformView({ nodeId, port, label }: { nodeId: string; port: string; label: string }) {
  const { waveform, loading, error } = useContext(OfflineTrackWaveformContext);
  const backend = useBackend();
  const key = viewKey("track-waveform", port);
  const open = useViewSettings(nodeId, key).open ?? true;
  return (
    <div className="space-y-2 border-t border-white/5 pt-2">
      <DataElement
        label={label}
        direction="output"
        endpoint={{ nodeId, element: port }}
        shape={waveform?.shape ?? []}
        action={
          <IconButton
            label={open ? "Hide track waveform" : "Show track waveform"}
            variant="ghost"
            size="inline"
            aria-expanded={open}
            className="nodrag nopan"
            onClick={() => backend.setViewSettings(nodeId, key, { open: !open })}
          >
            <ChartNoAxesCombined />
          </IconButton>
        }
      />
      {open &&
        (waveform?.peaks.length ? (
          <Waveform waveform={waveform} label={label} />
        ) : (
          <p className="px-2 pb-2 text-2xs text-muted-foreground" role={error ? "alert" : undefined}>
            {error ??
              (loading
                ? "Loading waveform…"
                : waveform
                  ? "This track has no samples."
                  : "Choose a track to view its waveform.")}
          </p>
        ))}
    </div>
  );
}
