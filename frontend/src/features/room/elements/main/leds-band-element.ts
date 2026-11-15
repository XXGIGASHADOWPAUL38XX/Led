import type { RoomElementData, RoomPosition } from "../../../../api/rooms.ts";
import type { NodeDescriptor } from "../../../../api/protocol.ts";
import { RoomElement } from "./room-element.ts";

export class LedsBandElement extends RoomElement {
  readonly kind = "leds_band";
  readonly nodeId: string;

  constructor(nodeId: string, roomId: string, position: RoomPosition, angle = 0) {
    super(nodeId, roomId, position, angle);
    this.nodeId = nodeId;
  }

  withAngle(angle: number): LedsBandElement {
    return new LedsBandElement(this.nodeId, this.roomId, this.position, angle);
  }

  /** Inclination around the strip's length: positive angles aim its face toward the floor. */
  get rotation(): [number, number, number] {
    return [((this.angle % 360) * Math.PI) / 180, 0, 0];
  }

  serialize(): RoomElementData {
    return { kind: this.kind, nodeId: this.nodeId, position: this.position, angle: this.angle };
  }
}

export const ledPointCount = (node: NodeDescriptor) =>
  Number(node.elements.find((element) => element.name === "number_points")!.value);
