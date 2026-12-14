import { useState } from "react";
import type { Endpoint, Snapshot } from "@/api/protocol";
import { useBackend } from "@/api/backend-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SelectElement } from "../nodes/elements";
import { compatiblePorts } from "../nodes/configuration";

export function WorkspaceConnections({ snapshot }: { snapshot: Snapshot }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          Connections ({snapshot.graph.connections.length})
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-[820px] overflow-auto"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <DialogTitle className="text-sm font-semibold">Connections</DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="sm">
              Close
            </Button>
          </DialogClose>
        </div>
        <ConnectionEditor snapshot={snapshot} />
      </DialogContent>
    </Dialog>
  );
}

function ConnectionEditor({ snapshot }: { snapshot: Snapshot }) {
  const backend = useBackend();
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const selected = source ? (JSON.parse(source) as Endpoint) : null;
  const sourcePort = snapshot.nodes
    .find((node) => node.id === selected?.nodeId)
    ?.ports.find((port) => port.name === selected?.element);
  const outputs = snapshot.nodes.flatMap((node) =>
    node.ports
      .filter((port) => port.direction === "out")
      .map((port) => ({
        value: JSON.stringify({ nodeId: node.id, element: port.name }),
        label: `${node.id}.${port.displayName ?? port.name}`,
      })),
  );
  const inputs = snapshot.nodes
    .filter((node) => node.id !== selected?.nodeId)
    .flatMap((node) =>
      node.ports
        .filter((port) => port.direction === "in" && (!sourcePort || compatiblePorts(sourcePort, port)))
        .map((port) => ({
          value: JSON.stringify({ nodeId: node.id, element: port.name }),
          label: `${node.id}.${port.name}`,
        })),
    );
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <SelectElement
          label="From"
          value={source}
          onValueChange={(value) => {
            setSource(value);
            setTarget("");
          }}
          options={outputs}
        />
        <SelectElement label="To" value={target} onValueChange={setTarget} options={inputs} />
        <Button
          disabled={!sourcePort || !inputs.some((input) => input.value === target)}
          onClick={() => void backend.graph.connect(JSON.parse(source), JSON.parse(target))}
        >
          Connect
        </Button>
      </div>
      {snapshot.graph.connections.map((edge) => (
        <div key={edge.id} className="mt-2 flex justify-between gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">
            {edge.source.nodeId}.{edge.source.element} → {edge.target.nodeId}.{edge.target.element}
          </span>
          <Button variant="destructive" size="inline" onClick={() => void backend.graph.disconnect(edge.id)}>
            Disconnect
          </Button>
        </div>
      ))}
    </>
  );
}
