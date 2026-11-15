import { useRoomCatalog } from "./use-room-catalog";
import { WorkspaceRoomRuntime } from "@/api/room-runtime";
import { RoomRuntimeContext } from "./room-runtime";
import { LedsBandElement } from "./elements/main/leds-band-element";
import { useMemo, useState, type ReactNode } from "react";
import { useBackend } from "@/api/backend-context";
import { useGraph, useRooms } from "@/api/hooks";
import { RoomContext } from "./room-context";
import { roomElements } from "./room-state";

export function RoomProvider({ roomId, children }: { roomId: string; children: ReactNode }) {
  const backend = useBackend();
  const snapshot = useGraph();
  const rooms = useRooms();
  const catalog = useRoomCatalog();
  const [error, setError] = useState("");
  const room = catalog.data?.find((room) => room.id === roomId);
  const elements = useMemo(
    () =>
      room?.fixtures.length
        ? room.fixtures.map((fixture) => new LedsBandElement(fixture.id, roomId, fixture.position, fixture.angle))
        : roomElements(snapshot?.graph, rooms, roomId),
    [room, snapshot, rooms, roomId],
  );
  const runtime = useMemo(
    () => (room?.fixtures.length ? new WorkspaceRoomRuntime(backend, room) : null),
    [backend, room],
  );
  return (
    <RoomRuntimeContext value={runtime}>
      <RoomContext
        value={{
          elements,
          update: (element) => {
            if (backend.node(element.nodeId)) backend.setRoomElement(roomId, element.serialize());
            if (room?.fixtures.some((fixture) => fixture.id === element.nodeId)) {
              void backend.assets
                .putRoom({
                  ...room,
                  fixtures: room.fixtures.map((fixture) =>
                    fixture.id === element.nodeId
                      ? { ...fixture, position: [...element.position], angle: element.angle }
                      : fixture,
                  ),
                })
                .then(
                  () => setError(""),
                  (error: Error) => setError(error.message),
                );
            }
          },
        }}
      >
        {children}
        {error && <p role="alert">{error}</p>}
      </RoomContext>
    </RoomRuntimeContext>
  );
}
