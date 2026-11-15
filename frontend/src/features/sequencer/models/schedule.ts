import type { ShowProject, ShowTrack, TemplateClip } from "../../../api/sequencer.ts";

export function trackOffsets(tracks: readonly ShowTrack[]) {
  let start = 0;
  return tracks.map((track) => {
    const offset = start;
    start += track.durationMs;
    return { track, offset };
  });
}
export const showDuration = (project: ShowProject) => project.tracks.reduce((sum, track) => sum + track.durationMs, 0);
export function resolveActiveClip(project: ShowProject, roomId: string, position: number) {
  const current = trackOffsets(project.tracks).find(
    ({ track, offset }) => offset <= position && position < offset + track.durationMs,
  );
  return current
    ? (project.clips.find(
        (clip) =>
          clip.roomId === roomId &&
          clip.occurrenceId === current.track.id &&
          clip.startMs <= position - current.offset &&
          position - current.offset < clip.endMs,
      ) ?? null)
    : null;
}
export function clipError(project: ShowProject, clip: TemplateClip) {
  const track = project.tracks.find((track) => track.id === clip.occurrenceId);
  if (
    !track ||
    !Number.isFinite(clip.startMs) ||
    !Number.isFinite(clip.endMs) ||
    clip.startMs < 0 ||
    clip.endMs <= clip.startMs ||
    clip.endMs > track.durationMs
  )
    return "Keep the clip within its music duration.";
  if (
    project.clips.some(
      (other) =>
        other.id !== clip.id &&
        other.roomId === clip.roomId &&
        other.occurrenceId === clip.occurrenceId &&
        other.startMs < clip.endMs &&
        clip.startMs < other.endMs,
    )
  )
    return "Clips cannot overlap in the same room and music.";
  return "";
}
