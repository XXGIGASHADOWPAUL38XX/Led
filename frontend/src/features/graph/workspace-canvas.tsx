import { RoomDockNode } from "./room-dock-node";
import { RoomDockPanel } from "./room-dock-panel";
import { useRoomDocks, type WorkspaceNodeData } from "./use-room-docks";
import { Button } from "@/components/ui/button";
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  ViewportPortal,
  applyEdgeChanges,
  applyNodeChanges,
  useConnection,
  useNodesInitialized,
  useOnViewportChange,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
  useViewport,
  type Connection as FlowConnection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
  type ReactFlowProps,
} from "@xyflow/react";
import {
  type MouseEvent as ReactMouseEvent,
  type Ref,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Endpoint, Graph, NodeDescriptor } from "@/api/protocol";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus } from "@/api/hooks";
import { compatiblePorts, scalarBroadcast } from "@/features/nodes/configuration";
import { LiveNode } from "../nodes/live-node";
import { MapSubgraphCard, MappedNodeCard } from "../nodes/map-subgraph-card";
import {
  connectMap,
  disconnectMap,
  editMap,
  mapOwner,
  projectMapGroups,
  sliceInput,
  sliceOutput,
  type MapProjection,
} from "./map-groups";
import { layoutGraph } from "./graph-layout";
import { isDialogOpen, isTyping } from "./shortcuts";
import { compatibleTerminals, terminalKey } from "./terminal-compatibility";
import { useNodeClipboard } from "./use-node-clipboard";
import { WorkspaceContext } from "./workspace-context";
import { WireBundleEdge, type WireBundle } from "./wire-bundle-edge";

export type CanvasHandle = {
  insertionPosition: () => [number, number];
  focusedMapInsertion: () => { groupId: string; position: [number, number] } | null;
  arrange: () => Promise<unknown>;
};

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
const MODIFIER_KEYS = ["Control", "Meta"];
const DELETE_KEYS = ["Delete", "Backspace"];
const PAN_BUTTONS = [1, 2];
const MapCanvas = createContext<{
  maps: MapProjection;
  toggle: (id: string) => void;
} | null>(null);

const WorkspaceNode = memo(function WorkspaceNode({ id, selected, data }: NodeProps<Node<WorkspaceNodeData>>) {
  const map = useContext(MapCanvas);
  const group = map?.maps.groups.get(id);
  const child = map?.maps.children.get(id);
  if (group && data.mapSize) return <MapSubgraphCard group={group} {...data.mapSize} toggle={() => map!.toggle(id)} />;
  if (child) return <MappedNodeCard child={child} selected={selected} />;
  return data.dock ? <RoomDockNode id={id} dock={data.dock} /> : <LiveNode id={id} selected={selected} />;
});

const nodeTypes = { live: WorkspaceNode };
const edgeTypes = { wireBundle: WireBundleEdge };

/** Mirror the backend graph; keep React Flow's own state (selection, measures, active drag) per id. */
function toNodes(maps: MapProjection, previous: Node[]): Node[] {
  const known = new Map(previous.map((node) => [node.id, node]));
  return maps.graph.nodes.map(({ id, position: [x, y] }) => {
    const node = known.get(id);
    if (node?.dragging) return node;
    return {
      id,
      type: "live",
      dragHandle: ".node-drag-handle",
      data: {},
      ...node,
      position: { x, y },
      parentId: maps.children.get(id)?.group.id,
    };
  });
}
function toEdges(maps: MapProjection, previous: Edge[]): Edge[] {
  const selected = new Set(previous.filter((edge) => edge.selected).map((edge) => edge.id));
  return maps.graph.connections.map(({ id, source, target }) => ({
    id,
    source: source.nodeId,
    sourceHandle: source.element,
    target: target.nodeId,
    targetHandle: target.element,
    reconnectable: maps.wires.has(id) ? false : "target",
    selected: selected.has(id),
    ariaLabel: `${source.nodeId}.${source.element} → ${target.nodeId}.${target.element}`,
  }));
}
const endpoint = (nodeId: string, element: string | null | undefined): Endpoint => ({ nodeId, element: element! });
const attached = (edge: Edge, key: string) =>
  terminalKey(endpoint(edge.source, edge.sourceHandle), "output") === key ||
  terminalKey(endpoint(edge.target, edge.targetHandle), "input") === key;
const wirePair = (edge: Edge) => JSON.stringify([edge.source, edge.target]);

export function WorkspaceCanvas({
  graph,
  descriptors,
  ref,
}: {
  graph: Graph;
  descriptors: readonly NodeDescriptor[];
  ref?: Ref<CanvasHandle>;
}) {
  const backend = useBackend();
  const status = useBackendStatus();
  const flow = useReactFlow();
  const viewport = useViewport();
  const initialized = useNodesInitialized();
  const [collapsedMaps, setCollapsedMaps] = useState<ReadonlySet<string>>(() => new Set());
  const maps = useMemo(() => projectMapGroups(graph, collapsedMaps), [graph, collapsedMaps]);
  const [source, setSource] = useState(maps);
  const [nodes, setNodes] = useState(() => toNodes(maps, []));
  const [edges, setEdges] = useState(() => toEdges(maps, []));
  const [showAllWires, setShowAllWires] = useState(false);
  const [expandedBundle, setExpandedBundle] = useState<string | null>(null);
  if (source !== maps) {
    setSource(maps);
    setNodes((previous) => toNodes(maps, previous));
    setEdges((previous) => toEdges(maps, previous));
  }
  const toggle = useCallback(
    (id: string) =>
      setCollapsedMaps((previous) => {
        const next = new Set(previous);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );

  // React Flow drops a node's handle bounds when it re-adopts our nodes between measuring them and our applying that
  // measure (e.g. a paste selection landing meanwhile); the node keeps its size but never draws its wires again.
  const unbounded = useStore((state) =>
    [...state.nodeLookup.values()]
      .filter((node) => node.measured.width && !node.internals.handleBounds)
      .map((node) => node.id)
      .join("\n"),
  );
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    if (unbounded) updateNodeInternals(unbounded.split("\n"));
  }, [unbounded, updateNodeInternals]);

  const pointer = useRef<{ x: number; y: number } | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const sizes = useMemo(() => {
    const result = new Map(
      [...maps.groups].map(([id, group]) => [
        id,
        group.expanded ? { width: 580, height: 220 } : { width: 348, height: 112 },
      ]),
    );
    for (const node of nodes) {
      const size = node.parentId ? result.get(node.parentId) : undefined;
      if (!size) continue;
      size.width = Math.max(size.width, node.position.x + (node.measured?.width ?? 288) + 120);
      size.height = Math.max(size.height, node.position.y + (node.measured?.height ?? 228) + 24);
    }
    return result;
  }, [maps, nodes]);
  const mapContext = useMemo(() => ({ maps, toggle }), [maps, toggle]);
  const sizedNodes = useMemo(
    () =>
      sizes.size
        ? nodes.map((node) => {
            const mapSize = sizes.get(node.id);
            return mapSize ? { ...node, data: { mapSize }, style: mapSize } : node;
          })
        : nodes,
    [nodes, sizes],
  );
  const docks = useRoomDocks(wrapper, descriptors, graph.nodes, sizedNodes, viewport);
  const dockZoom = useRef(viewport.zoom);
  const onViewportEnd = useCallback(
    ({ zoom }: { zoom: number }) => {
      if (zoom === dockZoom.current) return;
      dockZoom.current = zoom;
      updateNodeInternals([...docks.ids]);
    },
    [docks.ids, updateNodeInternals],
  );
  useOnViewportChange({ onEnd: onViewportEnd });
  const visibleEdges = useMemo(() => {
    const byId = new Map(descriptors.map((node) => [node.id, node]));
    return edges.flatMap((edge) => {
      if (docks.hiddenIds.has(edge.source) || docks.hiddenIds.has(edge.target)) return [];
      const source = byId.get(edge.source)?.ports.find((port) => port.name === edge.sourceHandle);
      const target = byId.get(edge.target);
      const input = target?.ports.find((port) => port.name === edge.targetHandle);
      const ariaLabel = `${edge.source}.${source?.displayName ?? edge.sourceHandle} → ${edge.target}.${input?.displayName ?? edge.targetHandle}`;
      const count = source && input && scalarBroadcast(source, input);
      if (!count) return [{ ...edge, ariaLabel }];
      const label = `1 → ${count} ${target?.type === "FixtureGroup" ? "fixtures" : "values"}`;
      return [
        {
          ...edge,
          label,
          ariaLabel: `${ariaLabel} · ${label}`,
          labelStyle: { fill: "var(--foreground)", fontSize: 11 },
          labelBgStyle: { fill: "var(--background)" },
        },
      ];
    });
  }, [edges, docks.hiddenIds, descriptors]);
  const processingGraph = useMemo(() => {
    const ids = new Set(descriptors.filter((node) => !node.workspaceSide).map((node) => node.id));
    return {
      nodes: graph.nodes.filter((node) => ids.has(node.id)),
      connections: graph.connections.filter((edge) => ids.has(edge.source.nodeId) && ids.has(edge.target.nodeId)),
    };
  }, [graph, descriptors]);
  const fitOptions = useMemo(
    () => ({
      nodes: processingGraph.nodes.map(({ id }) => ({ id })),
      padding: {
        left: `${docks.leftWidth + 40}px` as const,
        right: `${docks.rightWidth + 40}px` as const,
        top: "40px" as const,
        bottom: "40px" as const,
      },
    }),
    [processingGraph, docks.leftWidth, docks.rightWidth],
  );
  const insertionPosition = useCallback((): [number, number] => {
    const rect = wrapper.current!.getBoundingClientRect();
    const { x, y } = flow.screenToFlowPosition(
      pointer.current ?? { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 },
    );
    return [x, y];
  }, [flow]);
  const groupAt = useCallback(
    (target: EventTarget | null) => {
      const id = target instanceof Element ? target.closest<HTMLElement>(".react-flow__node")?.dataset.id : undefined;
      return id ? (maps.children.get(id)?.group ?? maps.groups.get(id)) : undefined;
    },
    [maps],
  );
  const layout = useCallback(() => {
    const sizes = new Map(
      flow
        .getNodes()
        .map((node) => [node.id, { width: node.measured?.width ?? 0, height: node.measured?.height ?? 0 }]),
    );
    return layoutGraph(processingGraph, sizes);
  }, [flow, processingGraph]);
  useImperativeHandle(
    ref,
    () => ({
      insertionPosition,
      arrange: () => backend.graph.move(layout()),
      focusedMapInsertion: () => {
        const group = groupAt(document.activeElement);
        if (!group) return null;
        if (!group.expanded) toggle(group.id);
        let x = 0;
        for (const child of group.definition.graph.nodes) {
          const id = group.children.get(child.id);
          const rendered = id === undefined ? undefined : flow.getNode(id);
          x = Math.max(x, child.position[0] + (rendered?.measured?.width ?? 288) + 48);
        }
        return { groupId: group.id, position: [x, 0] };
      },
    }),
    [backend, flow, groupAt, insertionPosition, layout, toggle],
  );
  const selectNodes = useCallback(
    (ids: string[]) => setNodes((items) => items.map((node) => ({ ...node, selected: ids.includes(node.id) }))),
    [],
  );
  const selectedNodes = useCallback(
    () => nodes.filter((node) => node.selected && !node.parentId && !docks.ids.has(node.id)).map((node) => node.id),
    [nodes, docks.ids],
  );
  useNodeClipboard(insertionPosition, selectedNodes, selectNodes);

  // A port has no selection of its own: clicking it selects its wires, which Delete then removes.
  const selectPort = useCallback((key: string, extend: boolean) => {
    if (!extend) setNodes((items) => items.map((node) => (node.selected ? { ...node, selected: false } : node)));
    setEdges((items) =>
      items.map((edge) => ({ ...edge, selected: attached(edge, key) || (extend && Boolean(edge.selected)) })),
    );
  }, []);
  const deleteWires = useCallback(
    async (deleted: Edge[]) => {
      for (const edge of deleted) {
        if (edge.type === "wireBundle") continue;
        const wire = maps.wires.get(edge.id);
        if (wire) await disconnectMap(backend, wire);
        else await backend.graph.disconnect(edge.id);
      }
    },
    [backend, maps],
  );
  const disconnect = useCallback(
    (key: string) => void deleteWires(edges.filter((edge) => attached(edge, key))),
    [deleteWires, edges],
  );
  const origin = useConnection((connection) =>
    connection.inProgress
      ? terminalKey(
          endpoint(connection.fromHandle.nodeId, connection.fromHandle.id),
          connection.fromHandle.type === "source" ? "output" : "input",
        )
      : null,
  );
  const selectionKey = useMemo(
    () => JSON.stringify(nodes.filter(({ selected }) => selected).map(({ id }) => id)),
    [nodes],
  );
  const displayedEdges = useMemo(() => {
    const selectedNodes = new Set<string>(JSON.parse(selectionKey));
    const selectedWire = visibleEdges.some(({ selected }) => selected);
    const realIds = new Set(visibleEdges.map(({ id }) => id));
    const originNode: string | undefined = origin ? JSON.parse(origin)[0] : undefined;
    const pairs = new Map<string, Edge[]>();
    for (const edge of visibleEdges) {
      const key = wirePair(edge);
      const wires = pairs.get(key);
      if (wires) wires.push(edge);
      else pairs.set(key, [edge]);
    }
    return [...pairs].flatMap(([key, wires]): Edge[] => {
      const example = wires[Math.floor(wires.length / 2)];
      const incident = selectedNodes.has(example.source) || selectedNodes.has(example.target);
      const focus = selectedNodes.size > 0 || selectedWire;
      const dim = (edge: Edge) =>
        focus && !incident && !edge.selected ? { ...edge, style: { ...edge.style, opacity: 0.22 } } : edge;
      if (
        showAllWires ||
        wires.length === 1 ||
        key === expandedBundle ||
        originNode === example.source ||
        originNode === example.target ||
        wires.some(({ selected }) => selected)
      ) {
        return wires.map(dim);
      }
      let id = `wireBundle:${key}`;
      while (realIds.has(id)) id += "_";
      const bundle: WireBundle = {
        id,
        type: "wireBundle",
        source: example.source,
        sourceHandle: example.sourceHandle,
        target: example.target,
        targetHandle: example.targetHandle,
        selectable: false,
        deletable: false,
        reconnectable: false,
        focusable: false,
        data: {
          signals: wires.map(({ ariaLabel }) => ariaLabel!),
          expand: () => setExpandedBundle(key),
        },
      };
      return [dim(bundle)];
    });
  }, [visibleEdges, selectionKey, origin, showAllWires, expandedBundle]);
  const compatible = useMemo(() => {
    if (!origin) return null;
    const [nodeId, element, direction] = JSON.parse(origin) as [string, string, "input" | "output"];
    if (mapOwner(maps, { nodeId, element })) return null;
    const descriptors = graph.nodes.flatMap((node) => backend.node(node.id) ?? []);
    return compatibleTerminals(descriptors, { nodeId, element }, direction);
  }, [backend, origin, graph, maps]);
  const linked = useMemo(
    () =>
      new Set(
        maps.graph.connections.flatMap((edge) => [
          terminalKey(edge.source, "output"),
          terminalKey(edge.target, "input"),
        ]),
      ),
    [maps],
  );
  const context = useMemo(
    () => ({
      compatible,
      origin,
      linked,
      selectPort,
      disconnect,
      resolveEndpoint: (port: Endpoint, flowId: string) =>
        maps.children.get(flowId)?.id === port.nodeId ? { ...port, nodeId: flowId } : port,
    }),
    [compatible, origin, linked, selectPort, disconnect, maps],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const projected = changes.map((change) =>
        change.type === "position" && change.position && maps.children.has(change.id)
          ? { ...change, position: { x: Math.max(126, change.position.x), y: Math.max(98, change.position.y) } }
          : change,
      );
      setNodes((items) => applyNodeChanges(projected, items));
      // Drag ends and arrow-key moves both report a settled position; one graph.move commits them.
      const moved = projected.flatMap((change) =>
        change.type === "position" && !docks.ids.has(change.id) && change.dragging === false && change.position
          ? [[change.id, [change.position.x, change.position.y] as [number, number]] as const]
          : [],
      );
      const outer = moved.filter(([id]) => !maps.children.has(id));
      const inner = new Map<string, Map<string, [number, number]>>();
      for (const [id, [x, y]] of moved) {
        const child = maps.children.get(id);
        if (!child) continue;
        const positions = inner.get(child.group.id) ?? new Map();
        const [left, top] = child.group.offset;
        positions.set(child.id, [x - left, y - top]);
        inner.set(child.group.id, positions);
      }
      const restore = (result: unknown) => {
        if (result === undefined) setNodes((items) => toNodes(maps, items));
      };
      if (outer.length) void backend.graph.move(Object.fromEntries(outer)).then(restore);
      for (const [id, positions] of inner)
        void editMap(backend, id, (definition) => ({
          ...definition,
          graph: {
            ...definition.graph,
            nodes: definition.graph.nodes.map((node) =>
              positions.has(node.id) ? { ...node, position: positions.get(node.id)! } : node,
            ),
          },
        })).then(restore);
    },
    [backend, maps, docks.ids],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) =>
      setEdges((items) =>
        applyEdgeChanges(
          changes.filter((change) => change.type !== "remove"),
          items,
        ),
      ),
    [],
  );
  const isValidConnection = useCallback(
    (connection: FlowConnection | Edge) => {
      const source = endpoint(connection.source, connection.sourceHandle);
      const target = endpoint(connection.target, connection.targetHandle);
      const sourceOwner = mapOwner(maps, source);
      const targetOwner = mapOwner(maps, target);
      if (sourceOwner || targetOwner)
        return Boolean(
          sourceOwner &&
          sourceOwner === targetOwner &&
          source.nodeId !== target.nodeId &&
          (maps.children.has(source.nodeId) || source.element === sliceInput) &&
          (maps.children.has(target.nodeId) || target.element === sliceOutput),
        );
      const output = backend
        .node(connection.source)
        ?.ports.find((port) => port.name === connection.sourceHandle && port.direction === "out");
      const input = backend
        .node(connection.target)
        ?.ports.find((port) => port.name === connection.targetHandle && port.direction === "in");
      return Boolean(output && input && connection.source !== connection.target && compatiblePorts(output, input));
    },
    [backend, maps],
  );
  const onConnect = useCallback(
    (connection: FlowConnection) => {
      const source = endpoint(connection.source, connection.sourceHandle);
      const target = endpoint(connection.target, connection.targetHandle);
      const owner = mapOwner(maps, source);
      if (owner) void connectMap(backend, maps, owner, { source, target });
      else void backend.graph.connect(source, target);
    },
    [backend, maps],
  );
  const onReconnect = useCallback(
    (edge: Edge, connection: FlowConnection) => {
      void backend.graph.connect(
        endpoint(connection.source, connection.sourceHandle),
        endpoint(connection.target, connection.targetHandle),
        edge.id,
      );
    },
    [backend],
  );
  // A wire leaves an input by its reconnect anchor or by dragging the input terminal itself. Dropping it
  // away from any terminal disconnects; a press without movement is a terminal click.
  const pressed = useRef({ x: 0, y: 0 });
  const press = useCallback((event: MouseEvent | TouchEvent | ReactMouseEvent) => {
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    pressed.current = { x: point.clientX, y: point.clientY };
  }, []);
  const moved = (event: MouseEvent | TouchEvent) => {
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    return Math.hypot(point.clientX - pressed.current.x, point.clientY - pressed.current.y) >= 4;
  };
  const onReconnectEnd: NonNullable<ReactFlowProps["onReconnectEnd"]> = (event, edge, _, state) => {
    if (state.isValid) return;
    const key = terminalKey(endpoint(edge.target, edge.targetHandle), "input");
    if (!moved(event)) selectPort(key, event.ctrlKey || event.metaKey);
    else if (!state.toHandle) void backend.graph.disconnect(edge.id);
  };
  const onConnectEnd: NonNullable<ReactFlowProps["onConnectEnd"]> = (event, state) => {
    if (state.isValid || state.toHandle || state.fromHandle?.type !== "target" || !moved(event)) return;
    disconnect(terminalKey(endpoint(state.fromHandle.nodeId, state.fromHandle.id), "input"));
  };
  const onBeforeDelete: NonNullable<ReactFlowProps["onBeforeDelete"]> = useCallback(
    // Delete only acts on a wire selection; nodes have an explicit Remove button, and a node selection
    // (which also selects the wires between its nodes) is left untouched.
    async ({ nodes, edges }) => !nodes.length && !isDialogOpen() && { nodes: [], edges },
    [],
  );
  const onEdgesDelete = useCallback((deleted: Edge[]) => void deleteWires(deleted), [deleteWires]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (isTyping() || isDialogOpen()) return;
      if (event.key === "Escape") {
        setExpandedBundle(null);
        setNodes((items) => items.map((node) => (node.selected ? { ...node, selected: false } : node)));
        setEdges((items) => items.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)));
      }
      if (!(event.metaKey || event.ctrlKey) || !["+", "=", "-", "0"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "0") void flow.zoomTo(1);
      else if (event.key === "-") void flow.zoomOut();
      else void flow.zoomIn();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [flow]);

  // Graphs without positions (e.g. from the generator) are laid out once their nodes are measured.
  const arranged = useRef("");
  useEffect(() => {
    const key = JSON.stringify([processingGraph.nodes.map((node) => node.id), processingGraph.connections]);
    if (
      !initialized ||
      status.connection !== "connected" ||
      processingGraph.nodes.length < 2 ||
      !processingGraph.nodes.every((node) => node.position.every((coordinate) => coordinate === 0)) ||
      arranged.current === key
    )
      return;
    arranged.current = key;
    void backend.graph.move(layout(), false).then(() => requestAnimationFrame(() => void flow.fitView(fitOptions)));
  }, [backend, processingGraph, initialized, status.connection, layout, flow, fitOptions]);

  return (
    <MapCanvas value={mapContext}>
      <WorkspaceContext value={context}>
        <div
          ref={wrapper}
          onPointerDownCapture={(event) => {
            if (
              event.target instanceof Element &&
              groupAt(event.target) &&
              !event.target.closest("button, input, textarea, select, a, [role=button], [contenteditable]")
            )
              event.target.closest<HTMLElement>(".react-flow__node")?.focus({ preventScroll: true });
          }}
          onPointerMove={(event) => {
            pointer.current = { x: event.clientX, y: event.clientY };
          }}
          className="relative min-h-0 flex-1 overflow-hidden border-y border-border"
        >
          <ReactFlow
            nodes={docks.nodes}
            edges={displayedEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onEdgeClick={(_, edge) => {
              if (edge.type === "wireBundle") (edge as WireBundle).data?.expand();
            }}
            onPaneClick={() => setExpandedBundle(null)}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onReconnect={onReconnect}
            onConnectStart={press}
            onConnectEnd={onConnectEnd}
            onReconnectStart={press}
            onReconnectEnd={onReconnectEnd}
            isValidConnection={isValidConnection}
            onBeforeDelete={onBeforeDelete}
            onEdgesDelete={onEdgesDelete}
            connectOnClick={false}
            deleteKeyCode={DELETE_KEYS}
            multiSelectionKeyCode={MODIFIER_KEYS}
            selectionOnDrag
            panOnDrag={PAN_BUTTONS}
            panOnScroll
            zoomActivationKeyCode={MODIFIER_KEYS}
            elevateNodesOnSelect={false}
            zoomOnDoubleClick={false}
            onlyRenderVisibleElements={initialized}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            colorMode="dark"
            fitView={processingGraph.nodes.length > 0}
            fitViewOptions={fitOptions}
          >
            <ViewportPortal>
              {[
                { key: "left", x: 0, width: docks.leftWidth },
                { key: "right", x: docks.size.width - docks.rightWidth, width: docks.rightWidth },
              ]
                .filter(({ width }) => width > 0)
                .map(({ key, x, width }) => (
                  <div
                    key={key}
                    aria-hidden
                    className="pointer-events-auto absolute z-10 bg-background"
                    style={{
                      left: (x - viewport.x) / viewport.zoom,
                      top: -viewport.y / viewport.zoom,
                      width: width / viewport.zoom,
                      height: docks.size.height / viewport.zoom,
                    }}
                  />
                ))}
            </ViewportPortal>
            {nodes.some((node) => node.selected && !node.parentId && !docks.ids.has(node.id)) && (
              <Panel position="top-center">
                <Button
                  variant="outline"
                  className="bg-card"
                  onClick={() => void backend.graph.groupNodes(selectedNodes())}
                >
                  Group into Map Subgraph
                </Button>
              </Panel>
            )}
            <Panel position="top-right" style={{ right: docks.rightWidth }}>
              <Button
                size="sm"
                variant="outline"
                className="bg-card"
                aria-pressed={showAllWires}
                onClick={() => setShowAllWires(!showAllWires)}
              >
                Show all wires
              </Button>
            </Panel>
            <Background
              style={{ clipPath: `inset(0 ${docks.rightWidth}px 0 ${docks.leftWidth}px)` }}
              variant={BackgroundVariant.Dots}
              color="var(--grid-dot)"
              gap={24}
              size={2}
            />
          </ReactFlow>
          {!!docks.leftWidth && (
            <RoomDockPanel
              side="left"
              width={docks.leftWidth}
              collapsed={docks.collapsed.left}
              toggle={() => docks.toggle("left")}
              scroll={(delta) => docks.scrollSide("left", delta)}
            />
          )}
          {!!docks.rightWidth && (
            <RoomDockPanel
              side="right"
              width={docks.rightWidth}
              collapsed={docks.collapsed.right}
              toggle={() => docks.toggle("right")}
              scroll={(delta) => docks.scrollSide("right", delta)}
            />
          )}
        </div>
      </WorkspaceContext>
    </MapCanvas>
  );
}
