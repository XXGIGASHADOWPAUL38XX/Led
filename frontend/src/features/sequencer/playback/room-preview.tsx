import { Canvas } from "@react-three/fiber";
import { useMemo } from "react";
import { SequencerRoomRuntime } from "@/api/room-runtime";
import { RoomRuntimeContext } from "@/features/room/room-runtime";
import { RoomContext } from "@/features/room/room-context";
import { roomSceneElements } from "@/features/room/element-registry";
import { RoomScene } from "@/features/room/scene/room-scene";
import { useSequencer, useSequencerEditor, useShowProject, useShowRoomStatus } from "../sequencer-context";

const liveOnly = () => false;

export function RoomPreview() {
  const project = useShowProject(),
    editor = useSequencerEditor(),
    store = useSequencer();
  const room = project?.rooms.find((room) => room.id === editor.roomId) ?? project?.rooms[0];
  const status = useShowRoomStatus(room?.id ?? "");
  const roomId = room?.id;
  const runtime = useMemo(() => (roomId ? new SequencerRoomRuntime(store, roomId) : null), [store, roomId]);
  const elements = useMemo(() => roomSceneElements(room), [room]);
  const clip = project?.clips.find((clip) => clip.id === status.activeClipId);
  const template = project?.templates.find((template) => template.id === clip?.templateId);
  return (
    <section aria-label="Sequencer room preview" className="relative min-h-0 flex-1 overflow-hidden bg-background">
      <div className="pointer-events-none absolute top-3 left-3 z-10 rounded bg-background/80 px-3 py-2 text-xs">
        <p className="font-medium">{room?.name ?? "No room selected"}</p>
        <p className="mt-1 text-muted-foreground">{template?.name ?? "No active template · Fixtures off"}</p>
      </div>
      {runtime && (
        <RoomRuntimeContext value={runtime}>
          <RoomContext value={{ elements, previewLighting: liveOnly, environment: room?.environment ?? "indoor", auditorium: room?.auditorium }}>
            <Canvas
              frameloop="demand"
              dpr={1}
              camera={{ position: [15, 9, 17], fov: 50, near: 0.1, far: 80 }}
              gl={{ antialias: false, alpha: false, powerPreference: "high-performance" }}
              fallback={<p role="status">WebGL is required for the room preview.</p>}
            >
              <RoomScene />
            </Canvas>
          </RoomContext>
        </RoomRuntimeContext>
      )}
      {status.error && (
        <p
          role="alert"
          className="text-destructive absolute right-3 bottom-3 left-3 rounded bg-background/90 p-3 text-xs"
        >
          {status.error}
        </p>
      )}
    </section>
  );
}
