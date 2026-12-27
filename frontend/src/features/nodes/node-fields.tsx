import { useEffect, useRef, useState } from "react";
import { useBackend } from "@/api/backend-context";
import { isArrayValue, type NodeDescriptor } from "@/api/protocol";
import type { NodeDefinition } from "./definition";
import { completeConfiguration, visibleField } from "./configuration";
import { Terminal } from "../graph/terminal";
import { FieldControl } from "./forms/field-control";

export function NodeFields({
  node,
  definition,
  save,
}: {
  node: NodeDescriptor;
  definition: NodeDefinition;
  save?: (parameters: Record<string, unknown>) => Promise<unknown>;
}) {
  const backend = useBackend();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const changes = useRef(draft);
  const pending = useRef(false);
  const [source, setSource] = useState(node);
  if (source !== node) {
    setSource(node);
    setDraft({});
  }
  useEffect(() => {
    changes.current = {};
  }, [node]);
  const complete = completeConfiguration(definition.fields, draft);
  async function commit(restoreOnFailure: string[] = []) {
    const parameters = changes.current;
    if (pending.current) return "A change is already being applied.";
    if (!Object.keys(parameters).length || !completeConfiguration(definition.fields, parameters))
      return "Complete the node settings before applying changes.";
    pending.current = true;
    setSaving(true);
    try {
      const structural = definition.fields.some(
        (field) =>
          Object.hasOwn(parameters, field.name) &&
          (field.rebuild ||
            node.elements.some((element) => element.name === field.name && element.shapeMode) ||
            field.bounds ||
            ["sequence", "expression", "node-reference", "curve", "axis"].includes(field.control)),
      );
      const result = save
        ? await save(parameters)
        : structural
          ? await backend.graph.configureNode(node.id, parameters)
          : await Promise.all(
              Object.entries(parameters).map(([name, value]) => backend.setElement(node.id, name, value)),
            );
      if (result !== undefined) {
        changes.current = {};
        setDraft({});
        setError("");
        return null;
      } else {
        if (restoreOnFailure.length) {
          const next = { ...parameters };
          for (const name of restoreOnFailure) delete next[name];
          changes.current = next;
          setDraft(next);
        }
        const message = backend.status.error || "Could not apply changes";
        setError(message);
        return message;
      }
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return (
    <div className="space-y-2">
      {definition.fields
        .filter(
          (field) =>
            visibleField(field, node) &&
            (field.control !== "port" || !definition.views.some((view) => view.data === field.name)),
        )
        .map((field) => {
          const element = node.elements.find((element) => element.name === field.name);
          if (!element) return null;
          const count = field.bounds
            ? Number(draft[field.bounds.from] ?? node.elements.find((item) => item.name === field.bounds!.from)?.value)
            : 0;
          const constrained = field.bounds
            ? { ...element, min: Math.floor(count * field.bounds.min), max: Math.floor(count * field.bounds.max) }
            : element;
          return (
            <div key={field.name} data-node-field={field.name} className="relative">
              {field.control !== "port" &&
                (field.control === "color" || !(element.disabled && isArrayValue(element.value))) &&
                node.ports.some((port) => port.name === field.name && port.direction === "in") && (
                  <Terminal
                    endpoint={{ nodeId: node.id, element: field.name }}
                    direction="input"
                    className="absolute top-3 -left-5"
                  />
                )}
              <FieldControl
                node={node}
                field={field}
                element={constrained}
                disabled={saving}
                parameters={draft}
                onParametersChange={(values) => {
                  if (pending.current) return;
                  const next = { ...changes.current, ...values };
                  changes.current = next;
                  setDraft(next);
                }}
                onCommit={(restoreOnFailure) =>
                  commit(restoreOnFailure ?? (field.control === "segmented" ? [field.name] : []))
                }
                value={
                  field.control !== "segmented" && Object.hasOwn(draft, field.name) ? draft[field.name] : element.value
                }
                onChange={(value) => {
                  if (pending.current) return;
                  const next = { ...changes.current, [field.name]: value };
                  for (const dependent of definition.fields.filter((item) => item.bounds?.from === field.name)) {
                    const bounds = dependent.bounds!;
                    const current = Number(
                      next[dependent.name] ?? node.elements.find((item) => item.name === dependent.name)?.value,
                    );
                    next[dependent.name] = Math.max(
                      Math.floor(Number(value) * bounds.min),
                      Math.min(Math.floor(Number(value) * bounds.max), current),
                    );
                  }
                  changes.current = next;
                  setDraft(next);
                }}
              />
            </div>
          );
        })}
      {error && (
        <p role="alert" className="text-2xs text-rose-300">
          {error}
        </p>
      )}
      {!complete && (
        <p role="status" className="text-2xs text-muted-foreground">
          Choose a source for each reference to finish the change.
        </p>
      )}
    </div>
  );
}
