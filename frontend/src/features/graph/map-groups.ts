import type { Connection, Endpoint, Graph, GraphNode, SubgraphDefinition, SubgraphEdit } from "@/api/protocol";
import type { BackendStore } from "@/api/store";

export const sliceInput = "slice_input";
export const sliceOutput = "slice_output";
const defaultDefinition: SubgraphDefinition = { graph: { nodes: [], connections: [] }, input: null, output: null };
const left = 126;
const top = 104;

export type MapGroup = {
  id: string;
  definition: SubgraphDefinition;
  expanded: boolean;
  offset: [number, number];
  children: Map<string, string>;
};
export type MapChild = { group: MapGroup; id: string };
export type MapWire = { group: MapGroup; id: string; boundary?: "input" | "output" };

function unique(used: Set<string>, parts: string[]) {
  // React Flow interpolates handle IDs into a quoted CSS selector during a drag.
  let id = encodeURIComponent(JSON.stringify(parts));
  while (used.has(id)) id += "#";
  used.add(id);
  return id;
}

export function projectMapGroups(graph: Graph, collapsed: ReadonlySet<string>) {
  const nodes: GraphNode[] = [];
  const connections = [...graph.connections];
  const usedNodes = new Set(graph.nodes.map(({ id }) => id));
  const usedEdges = new Set(connections.map(({ id }) => id));
  const groups = new Map<string, MapGroup>();
  const children = new Map<string, MapChild>();
  const wires = new Map<string, MapWire>();
  for (const node of graph.nodes) {
    nodes.push(node);
    if (node.type !== "MapSubgraph") continue;
    const definition = node.subgraph ?? defaultDefinition;
    const inner = definition.graph;
    const group: MapGroup = {
      id: node.id,
      definition,
      expanded: !collapsed.has(node.id),
      offset: [
        left - Math.min(0, ...inner.nodes.map(({ position }) => position[0])),
        top - Math.min(0, ...inner.nodes.map(({ position }) => position[1])),
      ],
      children: new Map(),
    };
    groups.set(node.id, group);
    if (!group.expanded) continue;
    for (const child of inner.nodes) {
      const id = unique(usedNodes, [node.id, child.id]);
      group.children.set(child.id, id);
      children.set(id, { group, id: child.id });
      nodes.push({
        ...child,
        id,
        position: [child.position[0] + group.offset[0], child.position[1] + group.offset[1]],
      });
    }
    const childPort = (endpoint: Endpoint) => ({ ...endpoint, nodeId: group.children.get(endpoint.nodeId)! });
    const push = (id: string, source: Endpoint, target: Endpoint, boundary?: MapWire["boundary"]) => {
      const renderedId = unique(usedEdges, [node.id, boundary ?? "wire", id]);
      wires.set(renderedId, { group, id, boundary });
      connections.push({ id: renderedId, source, target });
    };
    for (const edge of inner.connections) push(edge.id, childPort(edge.source), childPort(edge.target));
    if (definition.input) push("", { nodeId: node.id, element: sliceInput }, childPort(definition.input), "input");
    if (definition.output) push("", childPort(definition.output), { nodeId: node.id, element: sliceOutput }, "output");
  }
  return { graph: { nodes, connections }, groups, children, wires };
}

export type MapProjection = ReturnType<typeof projectMapGroups>;

export function mapOwner(maps: MapProjection, endpoint: Endpoint) {
  return (
    maps.children.get(endpoint.nodeId)?.group ??
    ([sliceInput, sliceOutput].includes(endpoint.element) ? maps.groups.get(endpoint.nodeId) : undefined)
  );
}

export function editMap(
  backend: BackendStore,
  groupId: string,
  change: (definition: SubgraphDefinition) => SubgraphDefinition,
  edit?: SubgraphEdit,
) {
  const node = backend.snapshot?.graph.nodes.find(({ id }) => id === groupId);
  if (!node) return Promise.resolve(undefined);
  const previous = node.subgraph ?? null;
  return backend.graph.updateSubgraph(groupId, previous, change(previous ?? defaultDefinition), edit);
}

export function disconnectMap(backend: BackendStore, wire: MapWire) {
  return editMap(
    backend,
    wire.group.id,
    (definition) => (wire.boundary ? { ...definition, [wire.boundary]: null } : definition),
    wire.boundary ? undefined : { disconnect: wire.id },
  );
}

export function connectMap(
  backend: BackendStore,
  maps: MapProjection,
  group: MapGroup,
  connection: Pick<Connection, "source" | "target">,
) {
  const fromChild = maps.children.get(connection.source.nodeId);
  const toChild = maps.children.get(connection.target.nodeId);
  const source = { ...connection.source, nodeId: fromChild?.id ?? group.id };
  const target = { ...connection.target, nodeId: toChild?.id ?? group.id };
  if (!toChild) return editMap(backend, group.id, (definition) => ({ ...definition, output: source }));
  if (fromChild)
    return editMap(
      backend,
      group.id,
      (definition) => ({
        ...definition,
        input:
          definition.input?.nodeId === target.nodeId && definition.input.element === target.element
            ? null
            : definition.input,
      }),
      { connect: { source, target } },
    );
  const definition = backend.snapshot?.graph.nodes.find(({ id }) => id === group.id)?.subgraph ?? defaultDefinition;
  const replaced = definition.graph.connections.find(
    ({ target: port }) => port.nodeId === target.nodeId && port.element === target.element,
  );
  const port = backend
    .node(group.id)
    ?.children?.find(({ id }) => id === target.nodeId)
    ?.ports.find(({ name }) => name === target.element);
  return editMap(
    backend,
    group.id,
    (current) => ({
      ...current,
      input: target,
      graph: {
        ...current.graph,
        nodes: current.graph.nodes.map((node) => {
          if (node.id !== target.nodeId) return node;
          const parameters = { ...node.parameters };
          delete parameters[target.element];
          if (port?.adaptiveShape) delete parameters.shape;
          return { ...node, parameters };
        }),
      },
    }),
    replaced ? { disconnect: replaced.id } : undefined,
  );
}
