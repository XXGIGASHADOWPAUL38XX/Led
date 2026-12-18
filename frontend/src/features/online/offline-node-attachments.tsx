import { useMutation } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useBackend } from "@/api/backend-context";
import type { NodeDescriptor } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { SelectElement } from "@/features/nodes/elements";
import { NodeView } from "@/features/nodes/node-views";
import { useSequencer, useShowTransport } from "@/features/sequencer/sequencer-context";
import { useOfflineExports } from "../offline/use-offline-exports";

type Port = NodeDescriptor["ports"][number];

export function OfflineNodeAttachments({
  node,
  roomId,
  ports,
}: {
  node: NodeDescriptor;
  roomId?: string;
  ports: Port[];
}) {
  return roomId ? (
    <RoomOfflineAttachments node={node} roomId={roomId} ports={ports} />
  ) : (
    <StandaloneOfflineAttachments node={node} />
  );
}

function RoomOfflineAttachments({ node, roomId, ports }: { node: NodeDescriptor; roomId: string; ports: Port[] }) {
  const store = useSequencer();
  const transport = useShowTransport();
  const scoped = store.roomId === roomId ? transport : null;
  const track = scoped?.occurrenceId ? scoped.offlineTracks?.[scoped.occurrenceId] : undefined;
  const warning =
    scoped?.offlineError || track?.error || (track?.state === "pending" ? "Preparing offline results…" : node.warning);
  return (
    <div className="space-y-2 rounded border border-border p-2 text-xs">
      <p className="font-medium">Offline nodes</p>
      {ports.map(({ name, displayName }) => (
        <NodeView key={name} node={node} view={{ kind: "bars", data: name, label: displayName ?? name, open: false }} />
      ))}
      {warning && <p role="status">{warning}</p>}
      <a className="text-primary underline-offset-2 hover:underline" href={`/player#${encodeURIComponent(roomId)}`}>
        Edit in player
      </a>
    </div>
  );
}

function StandaloneOfflineAttachments({ node }: { node: NodeDescriptor }) {
  const backend = useBackend();
  const attached = (node.elements.find((element) => element.name === "offline_nodes")?.value ?? []) as string[];
  const exports = useOfflineExports();
  const entries = exports.data ?? [];
  const save = useMutation({
    mutationFn: (ids: string[]) => backend.graph.configureNode(node.id, { offline_nodes: ids }),
  });
  const available = entries.filter((entry) => !attached.includes(entry.id));
  return (
    <div className="space-y-2 rounded border border-border p-2 text-xs">
      <p className="font-medium">Offline nodes</p>
      {attached.map((id) => (
        <div key={id} className="flex items-center justify-between gap-2">
          <span>{entries.find((entry) => entry.id === id)?.metadata.name ?? id}</span>
          <Button
            size="inline"
            variant="ghost"
            disabled={save.isPending}
            onClick={() => save.mutate(attached.filter((item) => item !== id))}
          >
            Remove
          </Button>
        </div>
      ))}
      <SelectElement
        label="Attach offline node"
        value=""
        options={available.map((entry) => ({ value: entry.id, label: entry.metadata.name }))}
        disabled={save.isPending || available.length === 0}
        onValueChange={(id) => save.mutate([...attached, id])}
      />
      {node.warning === "Preparing offline results…" && (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-3 animate-spin" /> {node.warning}
        </p>
      )}
      {exports.error && <p role="alert">{exports.error.message}</p>}
    </div>
  );
}
