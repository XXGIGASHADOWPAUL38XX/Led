import type { ShowProject, TemplateClip } from "@/api/sequencer";

/** Closest legal placement, with stable tie-breaking toward the earlier free interval. */
export function placeClip(
  project: ShowProject,
  clip: TemplateClip,
  occurrenceId: string,
  requestedMs: number,
  snapMs = 0,
): TemplateClip | null {
  const track = project.tracks.find((track) => track.id === occurrenceId);
  const length = clip.endMs - clip.startMs;
  if (!track || length > track.durationMs) return null;
  const others = project.clips
    .filter((other) => other.id !== clip.id && other.roomId === clip.roomId && other.occurrenceId === occurrenceId)
    .sort((a, b) => a.startMs - b.startMs);
  const gaps: { start: number; end: number }[] = [];
  let start = 0;
  for (const other of others) {
    gaps.push({ start, end: other.startMs });
    start = other.endMs;
  }
  gaps.push({ start, end: track.durationMs });
  const wanted = Math.max(0, Math.min(track.durationMs - length, Math.round(requestedMs)));
  const anchors = [
    0,
    track.durationMs - length,
    Math.round(wanted / 1000) * 1000,
    ...others.flatMap((other) => [other.endMs, other.startMs - length]),
  ];
  const snapped =
    anchors
      .filter((time) => Math.abs(time - wanted) <= snapMs)
      .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || a - b)[0] ?? wanted;
  const candidates = gaps
    .filter((gap) => gap.end - gap.start >= length)
    .map((gap) => Math.max(gap.start, Math.min(gap.end - length, snapped)));
  const next = candidates.sort((a, b) => Math.abs(a - snapped) - Math.abs(b - snapped) || a - b)[0];
  return next === undefined ? null : { ...clip, occurrenceId, startMs: next, endMs: next + length };
}

export function resizeClip(
  project: ShowProject,
  clip: TemplateClip,
  requestedMs: number,
  edge: "start" | "end",
  snapMs: number,
): TemplateClip {
  const track = project.tracks.find((track) => track.id === clip.occurrenceId)!;
  const others = project.clips.filter(
    (other) => other.id !== clip.id && other.roomId === clip.roomId && other.occurrenceId === clip.occurrenceId,
  );
  const lower = Math.max(0, ...others.filter((other) => other.endMs <= clip.startMs).map((other) => other.endMs));
  const upper = Math.min(
    track.durationMs,
    ...others.filter((other) => other.startMs >= clip.endMs).map((other) => other.startMs),
  );
  const anchors = [lower, upper, Math.round(requestedMs / 1000) * 1000];
  const snapped =
    anchors
      .filter((time) => Math.abs(time - requestedMs) <= snapMs)
      .sort((a, b) => Math.abs(a - requestedMs) - Math.abs(b - requestedMs) || a - b)[0] ?? requestedMs;
  return edge === "start"
    ? { ...clip, startMs: Math.max(lower, Math.min(clip.endMs - 1, Math.round(snapped))) }
    : { ...clip, endMs: Math.min(upper, Math.max(clip.startMs + 1, Math.round(snapped))) };
}

export function clipTime(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}.${String(Math.round(milliseconds) % 1000).padStart(3, "0")}`;
}
