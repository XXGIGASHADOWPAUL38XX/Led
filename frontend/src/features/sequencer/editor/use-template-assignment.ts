import { assignTemplateClip, defaultClipBindings } from "../models/clip-assignment";
import { useSequencer, useSequencerEditor } from "../sequencer-context";

/** Prepare a library asset without importing it until the user saves the clip. */
export function useTemplateAssignment(report: (error: string) => void) {
  const store = useSequencer();
  const editor = useSequencerEditor();
  return async (templateId: string, occurrenceId: string, roomId: string, startMs: number, dropEndMs?: number) => {
    const project = store.snapshot?.project;
    const track = project?.tracks.find((track) => track.id === occurrenceId);
    if (!project || !track || !project.rooms.some((room) => room.id === roomId)) return false;
    if (!Number.isFinite(startMs) || startMs < 0 || startMs >= track.durationMs) {
      report("Choose a start within this music.");
      return false;
    }
    report("");
    const prepared = await store.prepareLibraryTemplate(templateId, roomId);
    if (!prepared) return false;
    const { template, sourceRoomId } = prepared;
    const endMs = dropEndMs ?? track.durationMs;
    if (dropEndMs !== undefined) {
      try {
        const current = store.snapshot?.project;
        const room = current?.rooms.find((room) => room.id === roomId);
        if (!current || !room) return false;
        const assigned = assignTemplateClip(
          current,
          template,
          {
            id: crypto.randomUUID(),
            roomId,
            occurrenceId,
            templateId: template.id,
            startMs,
            endMs,
          },
          defaultClipBindings(room, template),
        );
        if (!(await store.save(assigned.project))) return false;
        editor.selectClip(assigned.clip.id);
        return true;
      } catch (error) {
        report(error instanceof Error ? error.message : "Could not assign template");
        return false;
      }
    }
    editor.selectRoom(roomId);
    editor.editClip({ clipId: null, occurrenceId, roomId, template, sourceRoomId, startMs, endMs });
    return true;
  };
}
