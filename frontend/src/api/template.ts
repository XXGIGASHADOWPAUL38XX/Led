import { decodeEnvelope, encodeMessage, type Graph } from "./protocol.ts";
import type { components } from "./schema";
import { validRooms, type RoomsState } from "./rooms.ts";

export type TemplateMetadata = components["schemas"]["TemplateMetadata-Output"];
export type TemplateEntry = components["schemas"]["TemplateEntry"];
export const metadataForFilename = (filename: string): TemplateMetadata => ({
  name: filename.replace(/\.led$/i, ""),
  genre: null,
  author: null,
  roomId: null,
  description: null,
});

export type DisplayColor = [number, number, number] | [number, number, number, number];
export type SliceSelection = { axis: number; indices: number[] };
export type ViewSettings = {
  open?: boolean;
  mode?: "lines" | "bars";
  title?: string;
  range?: [number, number] | null;
  historyLength?: number;
  lineColors?: Record<string, DisplayColor>;
  hiddenSeries?: string[];
  expanded?: boolean;
  axisRanges?: Record<string, [number, number]>;
  slice?: SliceSelection;
};
export type DisplayState = Record<string, Record<string, ViewSettings>>;
export type Template = {
  roomId?: string;
  version: 1;
  graph: Graph;
  ui: DisplayState;
  rooms?: RoomsState;
  metadata?: TemplateMetadata;
};

export function templateSaveBody(template: Template): components["schemas"]["NodeAsset-Input"] {
  return {
    version: template.version,
    graph: template.graph,
    metadata: template.metadata!,
    ui: template.ui,
    rooms: template.rooms ?? {},
  };
}

export const MAX_TEMPLATE_BYTES = 64 * 1024 * 1024;
export const emptyViewSettings: ViewSettings = Object.freeze({});
export const viewKey = (kind: string, data = "") => JSON.stringify([kind, data]);

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonnegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function endpoint(value: unknown) {
  return object(value) && nonempty(value.nodeId) && nonempty(value.element);
}
function validSettings(value: unknown) {
  if (!object(value)) return false;
  const allowed = new Set([
    "open",
    "mode",
    "title",
    "range",
    "historyLength",
    "lineColors",
    "hiddenSeries",
    "expanded",
    "axisRanges",
    "slice",
  ]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return false;
  if (
    (value.open !== undefined && typeof value.open !== "boolean") ||
    (value.expanded !== undefined && typeof value.expanded !== "boolean")
  )
    return false;
  if (value.mode !== undefined && value.mode !== "lines" && value.mode !== "bars") return false;
  if (value.title !== undefined && typeof value.title !== "string") return false;
  if (value.slice !== undefined) {
    const slice = value.slice;
    if (
      !object(slice) ||
      Object.keys(slice).length !== 2 ||
      !nonnegativeInteger(slice.axis) ||
      !Array.isArray(slice.indices) ||
      !slice.indices.every(nonnegativeInteger)
    )
      return false;
  }
  if (
    value.range !== undefined &&
    value.range !== null &&
    !(
      Array.isArray(value.range) &&
      value.range.length === 2 &&
      value.range.every(finite) &&
      value.range[0] < value.range[1]
    )
  )
    return false;
  if (
    value.historyLength !== undefined &&
    !(
      finite(value.historyLength) &&
      Number.isInteger(value.historyLength) &&
      value.historyLength >= 10 &&
      value.historyLength <= 1000
    )
  )
    return false;
  if (
    value.hiddenSeries !== undefined &&
    !(Array.isArray(value.hiddenSeries) && value.hiddenSeries.every((id) => typeof id === "string"))
  )
    return false;
  if (
    value.lineColors !== undefined &&
    !(
      object(value.lineColors) &&
      Object.values(value.lineColors).every(
        (color) =>
          Array.isArray(color) &&
          [3, 4].includes(color.length) &&
          color.every((channel) => finite(channel) && channel >= 0 && channel <= 255),
      )
    )
  )
    return false;
  if (
    value.axisRanges !== undefined &&
    !(
      object(value.axisRanges) &&
      Object.entries(value.axisRanges).every(
        ([index, range]) =>
          /^\d+$/.test(index) &&
          Array.isArray(range) &&
          range.length === 2 &&
          range.every(finite) &&
          range[0] !== range[1],
      )
    )
  )
    return false;
  return true;
}

function validate(value: unknown): asserts value is Template {
  if (!object(value) || value.version !== 1) throw Error("Unsupported template version. Expected version 1.");
  if (value.roomId !== undefined && !nonempty(value.roomId)) throw Error("Invalid room.");
  if (value.metadata !== undefined) {
    const metadata = value.metadata;
    if (
      !object(metadata) ||
      !nonempty(metadata.name) ||
      Object.keys(metadata).some((key) => !["name", "genre", "author", "roomId", "description"].includes(key)) ||
      ![metadata.genre, metadata.author, metadata.roomId, metadata.description].every(
        (item) => item === null || typeof item === "string",
      )
    )
      throw Error("Invalid template metadata.");
  }
  const graph = value.graph;
  if (!object(graph) || !Array.isArray(graph.nodes) || !Array.isArray(graph.connections))
    throw Error("Invalid template graph.");
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (
      !object(node) ||
      !nonempty(node.id) ||
      !nonempty(node.type) ||
      !object(node.parameters) ||
      !Array.isArray(node.position) ||
      node.position.length !== 2 ||
      !node.position.every(finite) ||
      ids.has(node.id)
    )
      throw Error("Invalid template node.");
    ids.add(node.id);
  }
  if (
    graph.connections.some(
      (edge) => !object(edge) || !nonempty(edge.id) || !endpoint(edge.source) || !endpoint(edge.target),
    )
  )
    throw Error("Invalid template connection.");
  if (
    !object(value.ui) ||
    Object.entries(value.ui).some(
      ([id, views]) =>
        !ids.has(id) || !object(views) || Object.values(views).some((settings) => !validSettings(settings)),
    )
  )
    throw Error("Invalid template display settings.");
  if (value.rooms !== undefined && !validRooms(value.rooms, graph as Graph))
    throw Error("Invalid template room settings.");
}

export function encodeTemplate(template: Template) {
  validate(template);
  const bytes = encodeMessage({ type: "template", payload: template });
  if (bytes.byteLength > MAX_TEMPLATE_BYTES) throw Error("Template exceeds 64 MB.");
  return bytes;
}
export function decodeTemplate(bytes: ArrayBuffer | Uint8Array): Template {
  if (bytes.byteLength > MAX_TEMPLATE_BYTES) throw Error("Template exceeds 64 MB.");
  const message = decodeEnvelope(bytes);
  if (message.type !== "template") throw Error("Choose a .led template file.");
  const payload = message.payload;
  if (object(payload) && object(payload.metadata)) {
    const metadata = payload.metadata;
    payload.metadata = {
      name: metadata.name,
      genre: metadata.genre ?? null,
      author: metadata.author ?? metadata.creator ?? null,
      roomId: metadata.roomId ?? payload.roomId ?? null,
      description: metadata.description ?? null,
    };
  }
  validate(message.payload);
  return message.payload;
}
