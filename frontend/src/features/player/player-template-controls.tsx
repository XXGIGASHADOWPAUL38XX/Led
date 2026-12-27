import { useNavigate } from "react-router";
import { useBackend } from "@/api/backend-context";
import { decodeAsset, encodeAsset, type SavedPlayer } from "@/api/assets";
import { metadataForFilename } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { useShowProject, useShowStatus } from "@/features/sequencer/sequencer-context";

export function PlayerTemplateControls() {
  const backend = useBackend(),
    project = useShowProject(),
    status = useShowStatus();
  const navigate = useNavigate();
  if (!project) return null;
  const metadata = { ...metadataForFilename(project.name), author: project.author, roomId: project.roomId };
  function open(id: string, saved: SavedPlayer) {
    const { roomId, name, author } = saved.metadata;
    navigate(`/player?player=${encodeURIComponent(id)}#${encodeURIComponent(roomId)}`);
    return { ...metadataForFilename(name), author: author ?? null, roomId };
  }
  return (
    <AssetControls
      kind="players"
      metadata={metadata}
      rooms={project.rooms}
      disabled={status.disabled}
      list={backend.assets.players.list}
      load={async (id) => open(id, (await backend.assets.players.read(id)) as SavedPlayer)}
      loadFile={async (bytes) => {
        const saved = decodeAsset("player", bytes);
        const entry = await backend.assets.players.save(saved);
        return open(entry.id, saved);
      }}
      save={async (information) => {
        const metadata = { name: information.name, author: information.author, roomId: project.roomId! };
        if (information.roomId !== project.roomId) throw Error("Open the target room player before saving it.");
        const updated = { ...project, ...metadata };
        if (!(await backend.sequencer.save(updated))) throw Error(backend.sequencer.status.error);
        const saved: SavedPlayer = { version: 1, metadata, project: backend.sequencer.snapshot!.project };
        if (!backend.sequencer.playerId) await backend.assets.players.save(saved);
        return encodeAsset("player", saved);
      }}
    />
  );
}
