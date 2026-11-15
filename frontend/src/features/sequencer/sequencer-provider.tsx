import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_TIMELINE_ZOOM } from "./models/timeline-scale";
import { SequencerContext, useSequencer, type EditorState } from "./sequencer-context";

export function SequencerProvider({ children, roomId: assignedRoom }: { children: ReactNode; roomId: string }) {
  const store = useSequencer();
  const [roomId, selectRoom] = useState(assignedRoom),
    [clipId, selectClip] = useState<string | null>(null);
  const [editing, editClip] = useState<EditorState["editing"]>(null),
    [zoom, setZoom] = useState(DEFAULT_TIMELINE_ZOOM);
  useEffect(() => {
    const off = store.listen();
    void store.activateRoom(assignedRoom);
    return off;
  }, [store, assignedRoom]);
  return (
    <SequencerContext value={{ roomId, selectRoom, clipId, selectClip, editing, editClip, zoom, setZoom }}>
      {children}
    </SequencerContext>
  );
}
