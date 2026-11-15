import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useGraph } from "@/api/hooks";
import { decodeTemplate, metadataForFilename } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { useRoomCatalog } from "@/features/room/use-room-catalog";

export function TemplateControls() {
  const backend = useBackend(),
    status = useBackendStatus(),
    graph = useGraph();
  const catalog = useRoomCatalog();
  const metadata = { ...metadataForFilename("lighting-template.led"), roomId: graph?.roomId ?? null };
  async function load(bytes: Uint8Array, roomId: string) {
    const information = await backend.importTemplate(bytes, roomId);
    return { ...(information ?? metadata), roomId };
  }
  return (
    <AssetControls
      kind="nodes"
      metadata={metadata}
      rooms={catalog.data ?? []}
      disabled={status.connection !== "connected"}
      list={backend.templates.list}
      load={async (id, roomId) => load(new Uint8Array(await backend.templates.read(id)), roomId)}
      loadFile={load}
      save={async (information) => backend.templates.save(decodeTemplate(await backend.exportTemplate(information)))}
    />
  );
}
