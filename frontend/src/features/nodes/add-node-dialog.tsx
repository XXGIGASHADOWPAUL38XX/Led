import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useBackend } from "@/api/backend-context";
import { useGraph } from "@/api/hooks";
import type { NodeDescriptor, Endpoint } from "@/api/protocol";
import { CreationDialog, CreationForm, type CreationStep } from "../catalog/creation-dialog";
import { useCatalog } from "../catalog/catalog-context";
import type { NodeDefinition } from "./definition";
import { FieldControl, ReferenceControl } from "./forms/field-control";
import { completeConfiguration } from "./configuration";
import { availableNodeName } from "./node-name";

type AddNodeRequest = Parameters<ReturnType<typeof useBackend>["graph"]["addNode"]>[0];

export function AddNodeDialog({
  onClose,
  position,
  createNode,
  allowType,
}: {
  onClose: () => void;
  position: [number, number];
  createNode?: (request: AddNodeRequest) => Promise<unknown>;
  allowType?: (type: string) => boolean;
}) {
  const catalog = useCatalog();
  return (
    <CreationDialog
      itemName="node"
      options={Object.values(catalog).filter(({ type, roomOnly }) => !roomOnly && (allowType?.(type) ?? true))}
      onClose={onClose}
      renderForm={(definition, step) => (
        <NodeCreationForm definition={definition} position={position} createNode={createNode} {...step} />
      )}
    />
  );
}

function NodeCreationForm({
  definition,
  position,
  createNode,
  ...step
}: CreationStep & {
  definition: NodeDefinition;
  position: [number, number];
  createNode?: (request: AddNodeRequest) => Promise<unknown>;
}) {
  const backend = useBackend();
  const snapshot = useGraph();
  const [parameters, setParameters] = useState<Record<string, unknown>>({});
  const { type, title, description } = definition;
  const automaticName = availableNodeName(title, snapshot?.graph.nodes.map((node) => node.id) ?? []);
  // A type's default descriptor never changes while the backend runs.
  const prototype = useQuery({
    queryKey: ["node-type", type],
    queryFn: () => backend.graph.describeType(type),
    staleTime: Infinity,
  }).data;
  const node: NodeDescriptor | null = prototype ? { ...(prototype as NodeDescriptor), id: "" } : null;
  async function create(nodeId: string) {
    const values = { ...parameters };
    for (const field of definition.fields.filter((field) => field.control === "shape")) {
      values[field.name] ??= node!.elements.find((element) => element.name === field.name)!.value;
    }
    const connections = definition.fields
      .filter((field) => field.control === "port")
      .flatMap((field) => {
        const source = values[field.name] as Endpoint | null;
        delete values[field.name];
        return source ? [{ id: crypto.randomUUID(), source, target: { nodeId, element: field.name } }] : [];
      });
    const result = await (createNode ?? backend.graph.addNode)({
      nodeId,
      nodeType: type,
      parameters: values,
      connections,
      position,
    });
    if (!result) throw Error(backend.status.error || "Could not create node.");
  }
  return (
    <CreationForm
      {...step}
      description={description}
      defaultName={automaticName}
      disabled={!node || !completeConfiguration(definition.fields, parameters)}
      submit={create}
    >
      {!node ? (
        <p className="text-xs text-muted-foreground">Loading parameters…</p>
      ) : (
        definition.fields
          .filter((field) => !field.hidden && field.control !== "managed")
          .map((field) => {
            const element = node.elements.find((item) => item.name === field.name);
            if (!element) return null;
            const value = Object.hasOwn(parameters, field.name) ? parameters[field.name] : element.value;
            const onChange = (value: unknown) =>
              setParameters((previous) => {
                const next = { ...previous, [field.name]: value };
                if (
                  value &&
                  field.control === "port" &&
                  node.ports.some((port) => port.name === field.name && port.adaptiveShape)
                ) {
                  const source = value as Endpoint;
                  next.shape = snapshot!.nodes
                    .find((item) => item.id === source.nodeId)!
                    .ports.find((port) => port.name === source.element)!.shape;
                }
                return next;
              });
            const count = field.bounds
              ? Number(
                  parameters[field.bounds.from] ??
                    node.elements.find((item) => item.name === field.bounds!.from)?.value,
                )
              : 0;
            return (
              <div key={field.name}>
                {field.control === "port" ? (
                  <ReferenceControl
                    nodeId={node.id}
                    field={field}
                    value={(parameters[field.name] ?? null) as Endpoint | null}
                    onChange={onChange}
                  />
                ) : (
                  <FieldControl
                    node={node}
                    field={field}
                    parameters={parameters}
                    onParametersChange={(values) => setParameters((previous) => ({ ...previous, ...values }))}
                    element={
                      field.bounds
                        ? {
                            ...element,
                            min: Math.floor(count * field.bounds.min),
                            max: Math.floor(count * field.bounds.max),
                          }
                        : element
                    }
                    value={value}
                    onChange={onChange}
                  />
                )}
              </div>
            );
          })
      )}
    </CreationForm>
  );
}
