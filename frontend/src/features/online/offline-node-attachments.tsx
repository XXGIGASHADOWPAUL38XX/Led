import { useCallback, useState, useSyncExternalStore } from "react";
import { useMutation } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Link, useLocation } from "react-router";
import { useBackend } from "@/api/backend-context";
import { playerContext } from "@/api/node-document";
import type { NodeDescriptor } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { Terminal } from "@/features/graph/terminal";
import { SelectElement } from "@/features/nodes/elements";
import { NodeView } from "@/features/nodes/node-views";
import { NodeGroupDetails, NodeGroupPanel } from "@/features/nodes/stage-editor/node-group";
import { useSequencer, useShowProject } from "@/features/sequencer/sequencer-context";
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
    <StandaloneOfflineAttachments node={node} ports={ports} />
  );
}

function OfflineGroup({
  node,
  name,
  ports,
  remove,
}: {
  node: NodeDescriptor;
  name: string;
  ports: Port[];
  remove?: { disabled: boolean; execute: () => void };
}) {
  const [open, setOpen] = useState(true);
  return (
    <NodeGroupPanel>
      <NodeGroupDetails name={name} open={open} onToggle={setOpen}>
        {open &&
          ports.map((port) => (
            <NodeView
              key={port.name}
              node={node}
              view={{ kind: "bars", data: port.name, label: port.displayName ?? port.name, open: false }}
            />
          ))}
        {!ports.length && <p className="text-muted-foreground">No stream outputs enabled</p>}
        {remove && (
          <Button size="sm" variant="ghost" disabled={remove.disabled} onClick={remove.execute}>
            Remove
          </Button>
        )}
      </NodeGroupDetails>
      {!open && (
        <div className="space-y-0.5">
          {ports.map((port) => (
            <div className="relative h-3" key={port.name}>
              <Terminal
                endpoint={{ nodeId: node.id, element: port.name }}
                direction="output"
                displayName={port.displayName}
                className="absolute -right-4"
              />
            </div>
          ))}
        </div>
      )}
    </NodeGroupPanel>
  );
}

function groupedPorts(ports: Port[], stages: readonly { id: string; name: string }[]) {
  const groups = new Map(stages.map(({ id, name }) => [id, { name, ports: [] as Port[] }]));
  for (const port of ports) {
    const group = port.offlineGroup;
    if (!group) continue;
    const entry = groups.get(group.id) ?? { name: group.name, ports: [] };
    entry.name = group.name;
    entry.ports.push(port);
    groups.set(group.id, entry);
  }
  return [...groups];
}

function RoomOfflineAttachments({ node, roomId, ports }: { node: NodeDescriptor; roomId: string; ports: Port[] }) {
  const store = useSequencer();
  const project = useShowProject();
  const { search } = useLocation();
  const { playerId, roomOnly } = playerContext(search);
  const exports = useOfflineExports(!roomOnly);
  const warning = useSyncExternalStore(
    useCallback((listener) => store.subscribe("transport", listener), [store]),
    () => {
      if (store.roomId !== roomId || store.playerId !== (playerId ?? null)) return "";
      const transport = store.transport;
      const track = transport?.occurrenceId ? transport.offlineTracks?.[transport.occurrenceId] : undefined;
      return (
        transport?.offlineError || track?.error || (track?.state === "pending" ? "Preparing offline results…" : "")
      );
    },
    () => "",
  );
  if (roomOnly) return null;
  const stages = store.roomId === roomId && store.playerId === (playerId ?? null) ? (project?.offlineStages ?? []) : [];
  const names = new Map(exports.data?.map(({ id, metadata }) => [id, metadata.name]));
  const groups = groupedPorts(
    ports,
    stages.map(({ templateId: id }) => ({
      id,
      name: names.get(id) ?? id.replace(/\.led$/, ""),
    })),
  );
  return (
    <div className="space-y-2 text-xs">
      <p className="font-medium">Offline nodes</p>
      {groups.map(([id, group]) => (
        <OfflineGroup key={id} node={node} {...group} />
      ))}
      {(warning || node.warning) && <p role="status">{warning || node.warning}</p>}
      <Link
        className="text-primary underline-offset-2 hover:underline"
        to={`/player${search}#${encodeURIComponent(roomId)}`}
      >
        Edit in player
      </Link>
    </div>
  );
}

function StandaloneOfflineAttachments({ node, ports }: { node: NodeDescriptor; ports: Port[] }) {
  const backend = useBackend();
  const attached = (node.elements.find((element) => element.name === "offline_nodes")?.value ?? []) as string[];
  const exports = useOfflineExports();
  const entries = exports.data ?? [];
  const save = useMutation({
    mutationFn: (ids: string[]) => backend.graph.configureNode(node.id, { offline_nodes: ids }),
  });
  const available = entries.filter((entry) => !attached.includes(entry.id));
  const groups = groupedPorts(
    ports,
    attached.map((id) => ({
      id,
      name: entries.find((entry) => entry.id === id)?.metadata.name ?? id,
    })),
  );
  return (
    <div className="space-y-2 rounded border border-border p-2 text-xs">
      <p className="font-medium">Offline nodes</p>
      {groups.map(([id, group]) => (
        <OfflineGroup
          key={id}
          node={node}
          {...group}
          remove={{
            disabled: save.isPending,
            execute: () => save.mutate(attached.filter((item) => item !== id)),
          }}
        />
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
