import type { RoomPosition } from "../../../../api/rooms.ts";

/** Main elements own room placement; their editor and scene share this immutable model. */
export abstract class RoomElement {
  readonly id: string;
  readonly roomId: string;
  readonly position: RoomPosition;

  constructor(id: string, roomId: string, position: RoomPosition) {
    if (!position.every(Number.isFinite)) throw Error("Room placement must be finite.");
    this.id = id;
    this.roomId = roomId;
    this.position = position;
  }
}
