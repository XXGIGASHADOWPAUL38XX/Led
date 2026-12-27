import type { FieldDefinition } from "./definition.ts";
import { isArrayValue, type NodeDescriptor } from "../../api/protocol.ts";

export function visibleField(
  field: Pick<FieldDefinition, "hidden" | "visibleWhen">,
  node: NodeDescriptor,
  draft: Record<string, unknown> = {},
) {
  const condition = field.visibleWhen;
  return (
    !field.hidden &&
    (!condition ||
      condition.value === (draft[condition.field] ?? node.elements.find(({ name }) => name === condition.field)?.value))
  );
}

export function completeConfiguration(fields: FieldDefinition[], draft: Record<string, unknown>) {
  return fields.every((field) => {
    if (!["sequence", "expression"].includes(field.control) || !Object.hasOwn(draft, field.name)) return true;
    return (draft[field.name] as unknown[]).every((value) => {
      if (
        field.item === "token" &&
        (isArrayValue(value) || typeof value === "string" || (typeof value === "number" && Number.isFinite(value)))
      )
        return true;
      if (value === null || typeof value !== "object" || !("nodeId" in value) || typeof value.nodeId !== "string")
        return false;
      return field.item === "node" || ("element" in value && typeof value.element === "string");
    });
  });
}

export function scalarBroadcast(source: { shape: number[] }, target: { scalarBroadcast?: number }) {
  return source.shape.every((dimension) => dimension === 1) ? target.scalarBroadcast : undefined;
}

export function compatiblePorts(
  source: { shape: number[]; adaptiveShape?: boolean },
  target: {
    shape: number[];
    accepts?: number[];
    acceptsShapes?: number[][];
    acceptsEmpty?: boolean;
    adaptiveShape?: boolean;
    variadic?: boolean;
    scalarBroadcast?: number;
  },
) {
  if (source.adaptiveShape || scalarBroadcast(source, target)) return true;
  if (target.acceptsShapes) {
    return (
      source.shape.every((dimension) => dimension > 0) &&
      target.acceptsShapes.some(
        (shape) =>
          source.shape.length === shape.length &&
          shape.every((dimension, index) => dimension === 0 || dimension === source.shape[index]),
      )
    );
  }
  if (target.variadic && !target.accepts) return true;
  if (target.adaptiveShape && !target.accepts)
    return (
      (source.shape.length > 0 || target.shape.length === 0) &&
      source.shape.every((dimension) => dimension > 0 || (dimension === 0 && target.acceptsEmpty))
    );
  const shape = target.accepts ?? target.shape;
  return (
    source.shape.length === shape.length &&
    shape.every((dimension, index) => dimension === 0 || dimension === source.shape[index])
  );
}
