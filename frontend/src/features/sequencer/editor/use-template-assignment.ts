import { useSequencer, useSequencerEditor } from "../sequencer-context";

/** Prepare a library asset without importing it until the user saves the clip. */
export function useTemplateAssignment(report: (error: string) => void) {
  const store = useSequencer();
  const editor = useSequencerEditor();
  return async (templateId: string, occurrenceId: string, roomId: string, startMs: number) => {
    const project = store.snapshot?.project;
    const track = project?.tracks.find((track) => track.id === occurrenceId);
    if (!project || !track || !project.rooms.some((room) => room.id === roomId)) return false;
    const clips = project.clips.filter((clip) => clip.roomId === roomId && clip.occurrenceId === occurrenceId);
    if (
      !Number.isFinite(startMs) ||
      startMs < 0 ||
      startMs >= track.durationMs ||
      clips.some((clip) => clip.startMs <= startMs && startMs < clip.endMs)
    ) {
      report("Drop into an empty interval within this music.");
      return false;
    }
    report("");
    const prepared = await store.prepareLibraryTemplate(templateId, roomId);
    if (!prepared) return false;
    const { template, sourceRoomId } = prepared;
    const endMs = Math.min(
      track.durationMs,
      ...clips.filter((clip) => clip.startMs > startMs).map((clip) => clip.startMs),
    );
    editor.selectRoom(roomId);
    editor.editClip({ clipId: null, occurrenceId, roomId, template, sourceRoomId, startMs, endMs });
    return true;
  };
}
