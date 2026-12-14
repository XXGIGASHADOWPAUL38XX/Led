import { Button } from "@/components/ui/button";
import { useBackend } from "@/api/backend-context";
import { GraphScope, useBackendNode, useGraph, useViewSettings } from "@/api/hooks";
import { viewKey } from "@/api/template";
import { useCatalog } from "../catalog/catalog-context";
import { editMap, sliceInput, sliceOutput, type MapChild, type MapGroup } from "../graph/map-groups";
import { Terminal } from "../graph/terminal";
import { MapStreamScope } from "../streams/map-stream-scope";
import { AddNodeDialog } from "./add-node-dialog";
import { NodeCard } from "./live-node";
import { SelectElement } from "./elements";

const previewView = viewKey("bars", "input_data");

export function MapSubgraphCard({
  group,
  width,
  height,
  toggle,
}: {
  group: MapGroup;
  width: number;
  height: number;
  toggle: () => void;
}) {
  const backend = useBackend();
  const node = useBackendNode(group.id);
  const settings = useViewSettings(group.id, previewView);
  const { input, output } = group.definition;
  const shape = node?.ports.find((port) => port.name === "input_data")?.shape ?? [];
  const count = input && output ? (shape[0] ?? 1) : 1;
  const outputShape = node?.ports.find((port) => port.name === "data")?.shape ?? [];
  return (
    <article
      aria-label="Map Subgraph node"
      data-map-group={group.id}
      className="relative rounded-xl border border-violet-400/45 bg-card/30"
      style={{ width, height }}
    >
      <header className="node-drag-handle flex cursor-grab items-center gap-2 rounded-t-xl bg-card px-4 py-2">
        <strong className="text-sm">Map Subgraph</strong>
        <Button size="sm" variant="ghost" className="nodrag" aria-expanded={group.expanded} onClick={toggle}>
          {group.expanded ? "Collapse map group" : "Expand map group"}
        </Button>
        {group.expanded && <span className="text-2xs whitespace-nowrap text-muted-foreground">Ctrl+A to add</span>}
        {group.expanded && count > 1 && (
          <div className="nodrag ml-auto w-44 shrink-0">
            <SelectElement
              label="Preview group"
              value={String(Math.min((settings.slice?.indices[0] ?? 0) + 1, count))}
              options={Array.from({ length: count }, (_, index) => ({
                value: String(index + 1),
                label: String(index + 1),
              }))}
              onValueChange={(value) =>
                backend.setViewSettings(group.id, previewView, {
                  slice: { axis: shape.length - 1, indices: [Number(value) - 1] },
                })
              }
            />
          </div>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="nodrag ml-auto"
          aria-label={`Remove ${group.id}`}
          onClick={() => void backend.graph.removeNode(group.id)}
        >
          Remove
        </Button>
      </header>
      <div className="absolute top-[4.5rem] -left-1.5 flex items-center gap-2 text-2xs text-muted-foreground">
        <Terminal endpoint={{ nodeId: group.id, element: "input_data" }} direction="input" />
        <span title={shape.join(" × ")}>Input</span>
        {group.expanded && <Terminal endpoint={{ nodeId: group.id, element: sliceInput }} direction="output" />}
      </div>
      <div className="absolute top-[4.5rem] -right-1.5 flex items-center gap-2 text-2xs text-muted-foreground">
        {group.expanded && <Terminal endpoint={{ nodeId: group.id, element: sliceOutput }} direction="input" />}
        <span title={outputShape.join(" × ")}>Output</span>
        <Terminal endpoint={{ nodeId: group.id, element: "data" }} direction="output" />
      </div>
    </article>
  );
}

export function MappedAddNodeDialog({
  groupId,
  position,
  onClose,
}: {
  groupId: string;
  position: [number, number];
  onClose: () => void;
}) {
  const backend = useBackend();
  const catalog = useCatalog();
  const mapper = useBackendNode(groupId);
  const group = useGraph()?.graph.nodes.find(({ id }) => id === groupId);
  return (
    <GraphScope
      value={{ graph: group?.subgraph?.graph ?? { nodes: [], connections: [] }, nodes: mapper?.children ?? [] }}
    >
      <AddNodeDialog
        onClose={onClose}
        position={position}
        allowType={(type) => catalog[type].mapEligible}
        createNode={({ nodeId, nodeType, position, parameters, connections }) =>
          editMap(backend, groupId, (definition) => ({
            ...definition,
            graph: {
              nodes: [...definition.graph.nodes, { id: nodeId, type: nodeType, position, parameters }],
              connections: [...definition.graph.connections, ...connections],
            },
          }))
        }
      />
    </GraphScope>
  );
}

export function MappedNodeCard({ child, selected }: { child: MapChild; selected: boolean }) {
  const backend = useBackend();
  const mapper = useBackendNode(child.group.id);
  const settings = useViewSettings(child.group.id, previewView);
  const descriptors = mapper?.children ?? [];
  const descriptor = descriptors.find(({ id }) => id === child.id);
  if (!descriptor) return null;
  const { graph, input, output } = child.group.definition;
  const count = input && output ? (mapper?.ports.find(({ name }) => name === "input_data")?.shape[0] ?? 1) : 1;
  return (
    <GraphScope value={{ graph, nodes: descriptors }}>
      <MapStreamScope value={{ mapper: child.group.id, slice: Math.min(settings.slice?.indices[0] ?? 0, count - 1) }}>
        <NodeCard
          node={descriptor}
          selected={selected}
          saveTransforms={(settings) =>
            editMap(backend, child.group.id, (definition) => ({
              ...definition,
              graph: {
                ...definition.graph,
                nodes: definition.graph.nodes.map((node) => (node.id === child.id ? { ...node, ...settings } : node)),
              },
            }))
          }
          save={(parameters) =>
            editMap(
              backend,
              child.group.id,
              (definition) => ({
                ...definition,
                graph: {
                  ...definition.graph,
                  nodes: definition.graph.nodes.map((node) =>
                    node.id === child.id ? { ...node, parameters: { ...node.parameters, ...parameters } } : node,
                  ),
                },
              }),
              { configureChild: child.id },
            )
          }
          remove={() =>
            void editMap(backend, child.group.id, (definition) => ({
              graph: {
                nodes: definition.graph.nodes.filter(({ id }) => id !== child.id),
                connections: definition.graph.connections.filter(
                  ({ source, target }) => source.nodeId !== child.id && target.nodeId !== child.id,
                ),
              },
              input: definition.input?.nodeId === child.id ? null : definition.input,
              output: definition.output?.nodeId === child.id ? null : definition.output,
            }))
          }
        />
      </MapStreamScope>
    </GraphScope>
  );
}
