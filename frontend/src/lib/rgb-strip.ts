import type { ArrayValue } from "@/api/protocol";

const MAX_COLOR_STOPS = 512;

export function averageRgb(
  colors: ArrayValue["data"],
  from: number,
  to: number,
  edge: (index: number) => number,
  first: number,
  last: number,
) {
  const rgb = [0, 0, 0];
  for (let sample = first; sample < last; sample++) {
    const width = Math.min(to, edge(sample + 1)) - Math.max(from, edge(sample));
    for (let channel = 0; channel < 3; channel++) {
      rgb[channel] += Number(colors[sample * 3 + channel]) * width;
    }
  }
  return rgb.map((sum) => Math.round(sum / (to - from))).join(" ");
}

/** Draw every visible RGB frame at close zoom and average adjacent frames at overview scale. */
export function rgbStripGradient(
  colors: ArrayValue["data"],
  start: number,
  end: number,
  edge: (index: number) => number,
  first: number,
  last: number,
) {
  if (end <= start || last <= first) return undefined;
  const stops: string[] = [];
  const step = Math.ceil((last - first) / MAX_COLOR_STOPS);
  const percent = (time: number) => `${((time - start) / (end - start)) * 100}%`;
  for (let index = first; index < last; index += step) {
    const limit = Math.min(last, index + step);
    const from = Math.max(start, edge(index));
    const to = Math.min(end, edge(limit));
    if (to <= from) continue;
    const color = averageRgb(colors, from, to, edge, index, limit);
    stops.push(`rgb(${color}) ${percent(from)} ${percent(to)}`);
  }
  return stops.length ? `linear-gradient(to right, ${stops.join(", ")}, transparent 100%)` : undefined;
}
