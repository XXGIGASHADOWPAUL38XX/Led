import { useBackend } from "@/api/backend-context";
import { useBackendStatus } from "@/api/hooks";
import { decodeAsset, encodeAsset, type SavedRoom } from "@/api/assets";
import { metadataForFilename } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { useRoomCatalog } from "../use-room-catalog";
import type { ShowRoom } from "@/api/sequencer";

export function RoomTemplateControls({ roomId, workspace = false }: { roomId: string; workspace?: boolean }) {
  const backend = useBackend(),
    catalog = useRoomCatalog(),
    status = useBackendStatus();
  const room = catalog.data?.find((room) => room.id === roomId);
  if (!room) return null;
  const metadata = { ...metadataForFilename(room.name), author: room.author, genre: room.genre };
  async function install(saved: SavedRoom) {
    const next = { ...saved.room, ...saved.metadata } as ShowRoom;
    await backend.assets.putRoom(next);
    await backend.sequencer.refresh();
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
        const updated: ShowRoom = { ...room, ...metadata };
        await backend.assets.putRoom(updated);
        await backend.sequencer.refresh();
        const saved: SavedRoom = { version: 1, metadata, room: updated };
        await backend.assets.rooms.save(saved);
        return encodeAsset("room", saved);
      }}
    />
  );
}
