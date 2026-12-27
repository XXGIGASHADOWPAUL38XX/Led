import { useLocation, useNavigate } from "react-router";
import { nodeTemplateUrl, playerContext, type NodeTemplateOrigin } from "@/api/node-document";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useGraph, useNodeDocument } from "@/api/hooks";
import { decodeTemplate, metadataForFilename, type Template } from "@/api/template";
import { AssetControls } from "@/features/assets/asset-controls";
import { initializeNodeTemplate } from "@/api/initialize-node-template";
import { TemplateInitializationForm } from "./template-initialization-form";
import type { RoomOption } from "@/features/assets/asset-save-form";

export function TemplateControls({ rooms = [] }: { rooms?: readonly RoomOption[] }) {
  const backend = useBackend(),
    status = useBackendStatus(),
    graph = useGraph();
  const offline = backend.workspace === "offline";
  const document = useNodeDocument(),
    navigate = useNavigate();
  const context = playerContext(useLocation().search);
  const metadata = document?.metadata ?? {
    ...metadataForFilename(offline ? "offline-template.led" : "lighting-template.led"),
    roomId: graph?.roomId ?? null,
  };
  async function open(template: Template, roomId: string, id?: string) {
    const information = { ...(template.metadata ?? metadata), roomId: offline ? null : roomId };
    template.metadata = information;
    const origin: NodeTemplateOrigin | undefined = id ? { kind: "library", id, roomId: information.roomId } : undefined;
    const preview = !offline && graph?.roomId === roomId ? context : undefined;
    await backend.nodeDocuments.open(information.name, origin, template, preview);
    navigate(nodeTemplateUrl(information.name, backend.workspace, preview), { state: { nodeTemplate: origin } });
    return information;
  }
  return (
    <AssetControls
      kind={offline ? "offline" : "nodes"}
      metadata={metadata}
      rooms={rooms}
      disabled={status.connection !== "connected"}
      list={backend.templates.list}
      initialize={
        offline
          ? undefined
          : ({ perform, ...props }) => (
              <TemplateInitializationForm
                {...props}
                rooms={rooms}
                onInit={(room, preview) => {
                  perform(async () => {
                    const information = await initializeNodeTemplate(backend, room, preview);
                    navigate(nodeTemplateUrl(information.name, "online", preview));
                    return information;
                  });
                }}
              />
            )
      }
      load={async (id, roomId) => open(decodeTemplate(await backend.templates.read(id)), roomId, id)}
      loadFile={(bytes, roomId) => open(decodeTemplate(bytes), roomId)}
      save={async (information) => {
        const saved = await backend.templates.save(decodeTemplate(await backend.exportTemplate(information)));
        if (offline || information.roomId === backend.snapshot?.roomId) {
          const origin: NodeTemplateOrigin = { kind: "library", id: saved.id, roomId: information.roomId };
          backend.nodeDocuments.adopt(information.name, origin, information, context);
          navigate(nodeTemplateUrl(information.name, backend.workspace, context), { state: { nodeTemplate: origin } });
        } else await open(decodeTemplate(saved.bytes), information.roomId!, saved.id);
        return saved.bytes;
      }}
    />
  );
}
