import type { Graph } from "./protocol.ts";

export type RoomPosition = readonly [number, number, number];
export type RoomElementData = {
  kind: "leds_band";
  nodeId: string;
  position: RoomPosition;
  angle: number;
};
/** Serializable room configuration, independent of live signal arrays. */
export type RoomsState = Readonly<Record<string, readonly RoomElementData[]>>;
export const emptyRooms: RoomsState = Object.freeze({});

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function validRooms(value: unknown, graph: Graph): value is RoomsState {
  if (!object(value)) return false;
  const sources = new Set(
    graph.nodes.filter((node) => ["LedsNode", "BarGraphChart"].includes(node.type)).map((node) => node.id),
  );
  return Object.entries(value).every(([roomId, elements]) => {
    if (!roomId || !Array.isArray(elements)) return false;
    const ids = new Set<string>();
    return elements.every((element) => {
      if (
        !object(element) ||
        element.kind !== "leds_band" ||
        typeof element.nodeId !== "string" ||
        !sources.has(element.nodeId) ||
        ids.has(element.nodeId) ||
        typeof element.angle !== "number" ||
        !Number.isFinite(element.angle) ||
        !Array.isArray(element.position) ||
        element.position.length !== 3 ||
        !element.position.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate)) ||
        Object.keys(element).some((key) => !["kind", "nodeId", "angle", "position"].includes(key))
      )
        return false;
      ids.add(element.nodeId);
      return true;
    });
  });
}

export function reconcileRooms(rooms: RoomsState, graph: Graph): RoomsState {
  const sources = new Set(
    graph.nodes.filter((node) => ["LedsNode", "BarGraphChart"].includes(node.type)).map((node) => node.id),
  );
  let changed = false;
  const entries = Object.entries(rooms).map(([id, elements]) => {
    const kept = elements.filter((element) => sources.has(element.nodeId));
    changed ||= kept.length !== elements.length;
    return [id, kept] as const;
  });
  const next = changed ? Object.fromEntries(entries) : rooms;
  const defaults = next.default ?? [];
  const known = new Set(defaults.map((element) => element.nodeId));
  const added: RoomElementData[] = [];
  let height = Math.max(1, ...defaults.map((element) => element.position[1]));
  for (const nodeId of sources) {
    if (known.has(nodeId)) continue;
    height += 0.6;
    added.push({ kind: "leds_band", nodeId, position: [0, height, -5], angle: 0 });
  }
  return added.length ? { ...next, default: [...defaults, ...added] } : next;
}
