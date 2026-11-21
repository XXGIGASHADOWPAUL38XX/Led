import type { RoomElementData, RoomPosition } from "../../../../api/rooms.ts";
import type { ShowRoom } from "../../../../api/sequencer.ts";
import { RoomElement } from "./room-element.ts";

export class LedsBandElement extends RoomElement {
  readonly family = "band";
  readonly kind = "leds_band";
  readonly nodeId: string;

  constructor(
    nodeId: string,
    roomId: string,
    position: RoomPosition,
    readonly angle = 0,
    readonly name = nodeId,
    readonly count = 180,
    readonly length = 10,
    readonly roll = 0,
  ) {
    super(nodeId, roomId, position);
    if (!Number.isFinite(angle)) throw Error("Room placement must be finite.");
    this.nodeId = nodeId;
  }

  static fromFixture(roomId: string, fixture: Extract<ShowRoom["fixtures"][number], { kind: "leds_band" }>) {
    return new LedsBandElement(
      fixture.id,
      roomId,
      fixture.position,
      fixture.angle,
      fixture.name,
      fixture.numberPoints,
      fixture.length,
      fixture.roll,
    );
  }

  withAngle(angle: number): LedsBandElement {
    return new LedsBandElement(
      this.nodeId,
      this.roomId,
      this.position,
      angle,
      this.name,
      this.count,
      this.length,
      this.roll,
    );
  }

  /** Inclination around the strip's length: positive angles aim its face toward the floor. */
  get rotation(): [number, number, number] {
    return [((this.angle % 360) * Math.PI) / 180, 0, ((this.roll % 360) * Math.PI) / 180];
  }

  serialize(): RoomElementData {
    return { kind: this.kind, nodeId: this.nodeId, position: this.position, angle: this.angle };
  }
}
