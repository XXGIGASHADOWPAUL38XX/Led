import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useGraph, useRooms } from "@/api/hooks";
import { decodeAsset, encodeAsset, type SavedRoom } from "@/api/assets";
import { metadataForFilename } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { useRoomCatalog } from "../use-room-catalog";
import type { ShowRoom } from "@/api/sequencer";

export function RoomTemplateControls({ roomId, workspace = false }: { roomId: string; workspace?: boolean }) {
  const backend = useBackend(),
    catalog = useRoomCatalog(),
    status = useBackendStatus();
  const graph = useGraph(),
    placements = useRooms();
  const room = catalog.data?.find((room) => room.id === roomId);
  if (!room) return null;
  const workspaceFixtures: ShowRoom["fixtures"] = workspace
    ? (placements[roomId] ?? [])
        .map((element) => ({
          id: element.nodeId,
          name: element.nodeId,
          numberPoints: Number(
            graph?.nodes
              .find((node) => node.id === element.nodeId)
              ?.elements.find((element) => element.name === "number_points")?.value ?? 0,
          ),
          position: [...element.position] as [number, number, number],
          angle: element.angle,
        }))
        .filter((fixture) => fixture.numberPoints > 0)
    : room.fixtures;
  const fixtures = workspaceFixtures.length ? workspaceFixtures : room.fixtures;
  const metadata = { ...metadataForFilename(room.name), author: room.author, genre: room.genre };
  async function install(saved: SavedRoom) {
    const next = { ...saved.room, ...saved.metadata } as ShowRoom;
    await backend.assets.putRoom(next);
    await backend.sequencer.refresh();
    if (workspace)
      for (const fixture of next.fixtures) {
        if (backend.node(fixture.id))
          backend.setRoomElement(next.id, {
            kind: "leds_band",
            nodeId: fixture.id,
            position: fixture.position,
            angle: fixture.angle,
          });
      }
    if (workspace && next.id !== roomId) window.location.hash = next.id;
    return { ...metadataForFilename(next.name), author: next.author, genre: next.genre };
  }
  return (
    <AssetControls
      kind="rooms"
      metadata={metadata}
      disabled={status.connection !== "connected" || backend.sequencer.status.busy}
      list={backend.assets.rooms.list}
      load={async (id) => install((await backend.assets.rooms.read(id)) as SavedRoom)}
      loadFile={async (bytes) => install(decodeAsset("room", bytes))}
      save={async (information) => {
        const metadata = { name: information.name, author: information.author, genre: information.genre };
        const updated: ShowRoom = { ...room, ...metadata, fixtures };
        await backend.assets.putRoom(updated);
        await backend.sequencer.refresh();
        const saved: SavedRoom = { version: 1, metadata, room: updated };
        await backend.assets.rooms.save(saved);
        return encodeAsset("room", saved);
      }}
    />
  );
}
