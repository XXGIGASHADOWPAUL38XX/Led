import { useState, type ReactNode } from "react";
import { DEFAULT_TIMELINE_ZOOM } from "./models/timeline-scale";
import { SequencerContext, useRoomPlayback, type EditorState } from "./sequencer-context";

export function SequencerProvider({
  children,
  roomId: assignedRoom,
  playerId,
}: {
  children: ReactNode;
  roomId: string;
  playerId: string | null;
}) {
  useRoomPlayback(assignedRoom, playerId);
  const [roomId, selectRoom] = useState(assignedRoom),
    [clipId, selectClip] = useState<string | null>(null);
  const [editing, editClip] = useState<EditorState["editing"]>(null),
    [zoom, setZoom] = useState(DEFAULT_TIMELINE_ZOOM);
  return (
    <SequencerContext value={{ roomId, selectRoom, clipId, selectClip, editing, editClip, zoom, setZoom }}>
      {children}
    </SequencerContext>
  );
}
