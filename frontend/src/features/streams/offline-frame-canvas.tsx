import { useEffect, useRef, useState } from "react";
import type { ArrayValue } from "@/api/protocol";
import type { ViewSettings } from "@/api/template";
import type { ViewDefinition } from "../nodes/definition";
import { drawStream } from "./canvas-renderer";
import type { OfflineFramePreview, PlaybackTiming, TrackClock } from "./offline-port-data";
import { useOfflinePlaybackIndex } from "./use-offline-playback-index";

export function OfflineFrameCanvas({
  preview,
  title,
  view,
  settings,
  clock,
  timing,
}: {
  preview: OfflineFramePreview & { value: ArrayValue };
  title: string;
  view: ViewDefinition;
  settings: ViewSettings;
  clock?: TrackClock;
  timing?: PlaybackTiming;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [manual, setManual] = useState<number | null>(null);
  const playbackIndex = useOfflinePlaybackIndex(clock, timing);
  const following = Math.floor(playbackIndex ?? 0) * preview.stride;
  const frame = Math.max(0, Math.min(preview.count - 1, manual ?? following));
  const index = Math.floor(frame / preview.stride);
  const { value } = preview;

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const shape = value.shape.slice(1);
    const length = shape.reduce((product, size) => product * size, 1);
    const current = { ...value, shape, data: value.data.subarray(index * length, (index + 1) * length) };
    const observer = new ResizeObserver(draw);
    function draw() {
      if (!canvas || !context) return;
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      const pixelsWide = Math.round(width * ratio);
      const pixelsHigh = Math.round(height * ratio);
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawStream(context, width, height, current, null, view, settings, []);
    }
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [value, index, view, settings]);

  const resume = () => {
    if (clock && timing) setManual(null);
  };
  return (
    <div onPointerLeave={resume}>
      <canvas ref={ref} role="img" aria-label={title} className="block h-36 w-full" />
      {preview.count > 1 && (
        <div className="px-3 pb-2 text-xs text-muted-foreground">
          <input
            type="range"
            min={0}
            max={preview.count - 1}
            value={frame}
            className="w-full accent-primary"
            aria-label={`Analysis frame for ${title}`}
            onChange={(event) => setManual(event.currentTarget.valueAsNumber)}
            onBlur={resume}
          />
          <span>
            Frame {(index * preview.stride).toLocaleString()} of {(preview.count - 1).toLocaleString()}
          </span>
        </div>
      )}
    </div>
  );
}
