import { isArrayValue } from "@/api/protocol";
import type { components } from "@/api/schema";
import { rgbStripGradient } from "@/lib/rgb-strip";
import type { TimelineScale } from "../models/timeline-scale";
import type { TimeViewport } from "./music-grid";

type FrameSpectrum = components["schemas"]["FrameSpectrum"];

type Props = {
  spectrum: FrameSpectrum;
  offset: number;
  durationMs: number;
  scale: TimelineScale;
  view: TimeViewport;
};

export function FrameSpectrumBackground({ spectrum, offset, durationMs, scale, view }: Props) {
  const start = Math.max(0, view.firstMs);
  const end = Math.min(durationMs, view.lastMs);
  const { colors, hopMs } = spectrum;
  if (!isArrayValue(colors) || colors.shape[1] !== 3) return null;
  const background = rgbStripGradient(
    colors.data,
    start,
    end,
    (index) => index * hopMs,
    Math.max(0, Math.floor(start / hopMs)),
    Math.min(colors.shape[0], Math.ceil(end / hopMs)),
  );
  if (!background) return null;

  return (
    <div
      aria-hidden
      data-frame-spectrum
      className="pointer-events-none absolute inset-y-0 opacity-35"
      style={{
        left: scale.x(offset + start),
        width: scale.x(end - start),
        background,
      }}
    />
  );
}
