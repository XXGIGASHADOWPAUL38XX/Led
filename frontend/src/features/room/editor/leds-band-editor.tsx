import { useRoomNode } from "../room-runtime";
import { ledPointCount, type LedsBandElement } from "../elements/main/leds-band-element";
import { useRoom } from "../room-context";
import { AngleField } from "./angle-field";
import { RoomElementEditor } from "./room-element-editor";

export function LedsBandEditor({ element }: { element: LedsBandElement }) {
  const node = useRoomNode(element.nodeId);
  const { update } = useRoom();
  if (!node) return null;
  return (
    <RoomElementEditor element={element} title={`${element.nodeId} · ${ledPointCount(node)} LEDs`}>
      <AngleField value={element.angle} onChange={(angle) => update(element.withAngle(angle))} />
    </RoomElementEditor>
  );
}
