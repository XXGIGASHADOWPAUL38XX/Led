import type { RoomElementData, RoomPosition } from "../../../../api/rooms.ts";

/** Main elements own room placement; their editor and scene share this immutable model. */
export abstract class RoomElement {
  abstract readonly kind: RoomElementData["kind"];
  readonly id: string;
  readonly roomId: string;
  readonly position: RoomPosition;
  readonly angle: number;

  constructor(id: string, roomId: string, position: RoomPosition, angle: number) {
    if (!Number.isFinite(angle) || !position.every(Number.isFinite)) throw Error("Room placement must be finite.");
    this.id = id;
    this.roomId = roomId;
    this.position = position;
    this.angle = angle;
  }

  abstract get rotation(): [number, number, number];
  abstract withAngle(angle: number): RoomElement;
  abstract serialize(): RoomElementData;
}
