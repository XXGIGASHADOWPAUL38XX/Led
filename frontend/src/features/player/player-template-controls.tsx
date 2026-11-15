import { useBackend } from "@/api/backend-context";
import { decodeAsset, encodeAsset, type SavedPlayer } from "@/api/assets";
import { metadataForFilename } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { useShowProject, useShowStatus } from "@/features/sequencer/sequencer-context";

export function PlayerTemplateControls() {
  const backend = useBackend(),
    project = useShowProject(),
    status = useShowStatus();
  if (!project) return null;
  const metadata = { ...metadataForFilename(project.name), author: project.author, roomId: project.roomId };
  async function install(saved: SavedPlayer) {
    const snapshot = await backend.assets.players.restore(saved);
    const roomId = snapshot.roomId;
    await backend.sequencer.activateRoom(roomId);
    window.location.hash = roomId;
    return { ...metadataForFilename(saved.metadata.name), author: saved.metadata.author ?? null, roomId };
  }
  return (
    <AssetControls
      kind="players"
      metadata={metadata}
      rooms={project.rooms}
      disabled={status.disabled}
      list={backend.assets.players.list}
      load={async (id) => install((await backend.assets.players.read(id)) as SavedPlayer)}
      loadFile={async (bytes) => install(decodeAsset("player", bytes))}
      save={async (information) => {
        const metadata = { name: information.name, author: information.author, roomId: project.roomId! };
        if (information.roomId !== project.roomId) throw Error("Open the target room player before saving it.");
        const updated = { ...project, ...metadata };
        if (!(await backend.sequencer.save(updated))) throw Error(backend.sequencer.status.error);
        const saved: SavedPlayer = { version: 1, metadata, project: backend.sequencer.snapshot!.project };
        await backend.assets.players.save(saved);
        return encodeAsset("player", saved);
      }}
    />
  );
}
