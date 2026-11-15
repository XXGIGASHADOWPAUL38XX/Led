import type { components } from "./schema";
import { decodeEnvelope, encodeMessage, fromJson } from "./protocol.ts";

export type SavedRoom = components["schemas"]["SavedRoom-Output"];
export type SavedPlayer = components["schemas"]["SavedPlayer-Output"];

export function encodeAsset(kind: "room" | "player", asset: SavedRoom | SavedPlayer) {
  return encodeMessage({ type: kind, payload: asset });
}
export function decodeAsset(kind: "room", bytes: Uint8Array): SavedRoom;
export function decodeAsset(kind: "player", bytes: Uint8Array): SavedPlayer;
export function decodeAsset(kind: "room" | "player", bytes: Uint8Array): SavedRoom | SavedPlayer {
  // Old show projects used JSON. Backend validation still owns the entire restored document.
  if (kind === "player" && bytes.find((byte) => byte > 32) === 123) {
    const project = fromJson(JSON.parse(new TextDecoder().decode(bytes))) as SavedPlayer["project"];
    return {
      version: 1,
      metadata: {
        name: project.name,
        author: project.author ?? null,
        roomId: project.roomId ?? project.rooms[0]?.id ?? "default",
      },
      project,
    };
  }
  const envelope = decodeEnvelope(bytes);
  if (envelope.type !== kind) throw Error(`Choose a ${kind} file.`);
  return envelope.payload as SavedRoom | SavedPlayer;
}
