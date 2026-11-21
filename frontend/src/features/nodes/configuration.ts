import type { FieldDefinition } from "./definition.ts";
import { isArrayValue } from "../../api/protocol.ts";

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

export function compatiblePorts(
  source: { shape: number[] },
  target: {
    shape: number[];
    accepts?: number[];
    acceptsShapes?: number[][];
    adaptiveShape?: boolean;
    variadic?: boolean;
  },
) {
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
    return source.shape.length > 0 && source.shape.every((dimension) => dimension > 0);
  const shape = target.accepts ?? target.shape;
  return (
    source.shape.length === shape.length &&
    shape.every((dimension, index) => dimension === 0 || dimension === source.shape[index])
  );
}
