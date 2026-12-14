import { Button } from "@/components/ui/button";
import { useBackend } from "@/api/backend-context";
import { useBackendNode, useGraph } from "@/api/hooks";
import { Node } from "./node";
import { visibleField } from "./configuration";
import { AudioMonitorControls } from "./audio-monitor-controls";
import { NodeFields } from "./node-fields";
import { ArrayPortInspector, NodeView } from "./node-views";
import { useCatalog } from "../catalog/catalog-context";
import type { NodeDescriptor } from "@/api/protocol";
import { OutputTransformEditor } from "./transforms/output-transforms";
import { TransformGroupEditor, type TransformSettings } from "./transforms/transform-groups";

export function LiveNode({ id, selected, fixed = false }: { id: string; selected: boolean; fixed?: boolean }) {
  const node = useBackendNode(id);
  if (!node) return null;
  return node.type === "StreamPlayer" ? (
    <StreamPlayerCard node={node} selected={selected} fixed={fixed} />
  ) : (
    <NodeCard node={node} selected={selected} fixed={fixed} />
  );
}

function StreamPlayerCard({ node, selected, fixed }: { node: NodeDescriptor; selected: boolean; fixed: boolean }) {
  const roomId = useGraph()?.roomId;
  return <NodeCard node={node} selected={selected} fixed={fixed} roomManaged={Boolean(roomId)} />;
}

export function NodeCard({
  node,
  selected,
  fixed = false,
  save,
  saveTransforms,
  remove,
  roomManaged,
}: {
  node: NodeDescriptor;
  selected: boolean;
  fixed?: boolean;
  save?: (parameters: Record<string, unknown>) => Promise<unknown>;
  saveTransforms?: (settings: TransformSettings) => Promise<unknown>;
  remove?: () => void;
  roomManaged?: boolean;
}) {
  const backend = useBackend();
  const catalog = useCatalog();
  const id = node.id;
  const definition = catalog[node.type];
  if (!definition) return <p role="alert">Missing UI definition for {node.type}</p>;
  const saveProcessing =
    saveTransforms ?? ((settings: TransformSettings) => backend.graph.configureNode(id, {}, settings));
  const inlineOutputs = new Set(
    definition.fields
      .filter((field) => field.control === "expression")
      .flatMap(
        (field) =>
          node.elements
            .find((element) => element.name === field.name)
            ?.itemPorts?.filter(Boolean)
            .map((name) => `${name}_out`) ?? [],
      ),
  );
  for (const group of node.transformGroups ?? []) inlineOutputs.add(group.id);
  const operatorPipeline = definition.fields.some((field) => field.control === "expression");
  const rowOutputs = new Set<string>();
  if (operatorPipeline) {
    inlineOutputs.add("data");
    const arguments_ = node.elements.find(({ name }) => name === "arguments")?.value;
    if (Array.isArray(arguments_) && arguments_.length) rowOutputs.add("data");
    for (const operation of (node.elements.find((element) => element.name === "operations")?.value ?? []) as {
      name: string;
    }[]) {
      inlineOutputs.add(operation.name);
      rowOutputs.add(operation.name);
    }
  }
  const views = [
    ...definition.views.filter((view) => visibleField(view, node)),
    ...node.ports
      .filter(
        (port) =>
          port.direction === "out" &&
          !inlineOutputs.has(port.name) &&
          !definition.views.some((view) => view.data === port.name),
      )
      .map((port) => ({
        kind: "bars" as const,
        data: port.name,
        label: port.name,
        open: false,
      })),
  ];
  const shown = new Set([
    ...definition.fields.flatMap((field) => [field.name, field.addPort]),
    ...views.map((view) => view.data),
    ...node.elements.flatMap((element) => element.itemPorts ?? []),
  ]);
  const viewed = new Set(views.flatMap(({ data }) => (data ? [data] : [])));
  const inspected = new Set([
    ...viewed,
    ...rowOutputs,
    ...Object.keys(node.transforms ?? {}),
    ...(node.transformGroups ?? []).map(({ id }) => id),
  ]);
  return (
    <Node
      id={id}
      selected={selected}
      fixed={fixed}
      wide={operatorPipeline}
      title={node.displayName ?? (operatorPipeline && id !== node.type ? id : definition.title)}
      description={definition.description}
      inputs={node.ports
        .filter(
          (port) =>
            port.direction === "in" &&
            !shown.has(port.name) &&
            !definition.fields.some((field) => field.portsPrefix && port.name.startsWith(field.portsPrefix)),
        )
        .map((port) => ({ name: port.name, shape: port.accepts ?? port.shape }))}
    >
      <div className="flex items-center justify-between text-2xs text-muted-foreground">
        <span>{node.displayName || operatorPipeline ? definition.title : `${definition.category} · ${id}`}</span>
        {node.managedBy ? (
          <a href={node.managedRoute} className="underline">
            Managed by room
          </a>
        ) : (
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              if (remove) remove();
              else void backend.graph.removeNode(id);
            }}
            aria-label={`Remove ${id}`}
          >
            Remove
          </Button>
        )}
      </div>
      <NodeFields key={node.id} node={node} definition={definition} save={save} />
      {!save && definition.monitorOutputs && (
        <AudioMonitorControls nodeId={id} outputs={definition.monitorOutputs} />
      )}
      {node.lookaheadFrames && (
        <p className="text-2xs text-muted-foreground" title="Controlled by a downstream Window transform">
          Lookahead · {node.lookaheadFrames} frames
        </p>
      )}
      {node.warning && (
        <p role="status" className="text-2xs text-amber-300">
          {node.warning}
        </p>
      )}
      {!save && !roomManaged && definition.actions && (
        <div className="flex gap-2">
          {definition.actions.map((action) => (
            <Button
              key={action}
              onClick={() => {
                void backend.graph.runNode(id, action);
              }}
              className="flex-1 capitalize"
            >
              {action}
            </Button>
          ))}
        </div>
      )}
      {views.map((view, index) => (
        <NodeView
          key={`${view.data ?? view.kind}-${index}`}
          node={node}
          view={view}
          hidePort={inlineOutputs.has(view.data ?? "")}
        />
      ))}
      <OutputTransformEditor
        node={node}
        shown={viewed}
        rowOutputs={operatorPipeline ? rowOutputs : undefined}
        save={(transforms) => saveProcessing({ transforms })}
      />
      <TransformGroupEditor node={node} save={(transformGroups) => saveProcessing({ transformGroups })} />
      <ArrayPortInspector node={node} shown={inspected} />
    </Node>
  );
}
