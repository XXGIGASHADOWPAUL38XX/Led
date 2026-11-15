import type { Graph } from "../../api/protocol.ts";
import type { RoomsState } from "../../api/rooms.ts";
import { LedsBandElement } from "./elements/main/leds-band-element.ts";

export function roomElements(graph: Graph | undefined, rooms: RoomsState, roomId: string): LedsBandElement[] {
  const sources = new Set(graph?.nodes.filter((node) => node.type === "LedsNode").map((node) => node.id));
  return (rooms[roomId] ?? [])
    .filter((element) => sources.has(element.nodeId))
    .map((element) => new LedsBandElement(element.nodeId, roomId, element.position, element.angle));
}
