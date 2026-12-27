import type { BackendStore } from "./store";
import type { NodePlayerContext } from "./node-document";
import { metadataForFilename } from "./template";

export async function initializeNodeTemplate(
  backend: BackendStore,
  room: { id: string; name: string },
  context: NodePlayerContext,
) {
  const name = `Untitled — ${room.name}`;
  const source = `room-audio:${room.id}`;
  const stream = "Stream";
  const draft = {
    version: 1 as const,
    metadata: { ...metadataForFilename(name), roomId: room.id },
    ui: {},
    graph: {
      nodes: [{ id: stream, type: "StreamPlayer", position: [0, 0] as [number, number], parameters: {} }],
      connections: [
        ["audio", "audio_in"],
        ["sample_rate", "sample_rate_in"],
        ["enqueue_token", "enqueue_token"],
        ["genre", "genre_in"],
      ].map(([element, input]) => ({
        id: `${stream}/${input}`,
        source: { nodeId: source, element },
        target: { nodeId: stream, element: input },
      })),
    },
  };
  return (await backend.nodeDocuments.open(name, undefined, draft, context)).metadata;
}
