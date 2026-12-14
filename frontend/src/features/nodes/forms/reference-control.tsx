import { useState } from "react";
import { useGraph } from "@/api/hooks";
import type { NodeDescriptor } from "@/api/protocol";
import type { FieldDefinition } from "../definition";
import { compatiblePorts } from "../configuration";
import { ReferenceElement, SelectElement } from "../elements";

export type Reference = { nodeId: string; element?: string } | null;

export function ReferenceControl({
  nodeId,
  field,
  value,
  onChange,
  disabled = false,
  nodeOnly = false,
}: {
  nodeId: string;
  field: FieldDefinition;
  value: Reference;
  onChange: (value: Reference) => void;
  disabled?: boolean;
  nodeOnly?: boolean;
}) {
  const snapshot = useGraph();
  const [draft, setDraft] = useState<{ nodeId: string; elementId: string | null } | null>(null);
  const expectedShape = snapshot?.nodes
    .find((node) => node.id === nodeId)
    ?.elements.find((element) => element.name === field.matchInput)?.shape;
  const canConnect = (port: NodeDescriptor["ports"][number]) =>
    port.direction === "out" && (!expectedShape || compatiblePorts(port, { shape: expectedShape }));
  const nodes = (snapshot?.nodes ?? []).filter(
    (node) =>
      node.id !== nodeId &&
      (!field.nodeTypes || field.nodeTypes.includes(node.type)) &&
      (!expectedShape || node.ports.some(canConnect)),
  );
  const label = field.label ?? field.name.replaceAll("_", " ");
  if (nodeOnly)
    return (
      <SelectElement
        label={label}
        disabled={disabled}
        value={value?.nodeId ?? "automatic"}
        options={[
          { value: "automatic", label: "Automatic" },
          ...nodes.map((node) => ({ value: node.id, label: node.id })),
        ]}
        onValueChange={(id) => onChange(id === "automatic" ? null : { nodeId: id })}
      />
    );
  return (
    <ReferenceElement
      label={label}
      disabled={disabled}
      value={draft ?? (value ? { nodeId: value.nodeId, elementId: value.element ?? null } : null)}
      nodes={nodes.map((node) => ({
        id: node.id,
        label: node.id,
        elements: node.ports.filter(canConnect).map((port) => ({ id: port.name, label: port.displayName ?? port.name })),
      }))}
      onValueChange={(reference) => {
        if (reference && !reference.elementId) {
          setDraft(reference);
          return;
        }
        setDraft(null);
        onChange(reference ? { nodeId: reference.nodeId, element: reference.elementId! } : null);
      }}
    />
  );
}
