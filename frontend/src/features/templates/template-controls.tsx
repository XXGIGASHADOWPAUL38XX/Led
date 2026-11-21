import { useNavigate } from "react-router";
import { nodeTemplateUrl, type NodeTemplateOrigin } from "@/api/node-document";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useGraph, useNodeDocument } from "@/api/hooks";
import { decodeTemplate, metadataForFilename } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { useRoomCatalog } from "@/features/room/use-room-catalog";

export function TemplateControls() {
  const backend = useBackend(),
    status = useBackendStatus(),
    graph = useGraph();
  const catalog = useRoomCatalog();
  const document = useNodeDocument(),
    navigate = useNavigate();
  const metadata = document?.metadata ?? {
    ...metadataForFilename("lighting-template.led"),
    roomId: graph?.roomId ?? null,
  };
  async function load(bytes: Uint8Array, roomId: string, id?: string) {
    const template = decodeTemplate(bytes);
    const information = { ...(template.metadata ?? metadataForFilename("lighting-template")), roomId };
    template.metadata = information;
    const origin: NodeTemplateOrigin | undefined = id ? { kind: "library", id, roomId } : undefined;
    await backend.nodeDocuments.open(information.name, origin, template);
    navigate(nodeTemplateUrl(information.name), { state: { nodeTemplate: origin } });
    return information;
  }
  return (
    <AssetControls
      kind="nodes"
      metadata={metadata}
      rooms={catalog.data ?? []}
      disabled={status.connection !== "connected"}
      list={backend.templates.list}
      load={async (id, roomId) => load(new Uint8Array(await backend.templates.read(id)), roomId, id)}
      loadFile={load}
      save={async (information) => {
        const saved = await backend.templates.save(decodeTemplate(await backend.exportTemplate(information)));
        if (information.roomId === backend.snapshot?.roomId) {
          const origin: NodeTemplateOrigin = { kind: "library", id: saved.id, roomId: information.roomId };
          backend.nodeDocuments.adopt(information.name, origin, information);
          navigate(nodeTemplateUrl(information.name), { state: { nodeTemplate: origin } });
        } else await load(saved.bytes, information.roomId!, saved.id);
        return saved.bytes;
      }}
    />
  );
}
