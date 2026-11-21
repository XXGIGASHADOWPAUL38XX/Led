import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { LedsBandElement } from "../elements/main/leds-band-element";
import { useRoomEditor } from "../room-context";
import { AngleField } from "./angle-field";
import { FixtureNumber, PlacementFields } from "./placement-fields";
import { fixtureVector } from "./placement-values";
import { RoomElementEditor } from "./room-element-editor";

export function LedsBandEditor({ element }: { element: LedsBandElement }) {
  const { save, saving } = useRoomEditor();
  return (
    <RoomElementEditor element={element} title={`${element.name} · ${element.count} LEDs`}>
      <AngleField
        value={element.angle}
        disabled={saving}
        onChange={(angle) => {
          void save((room) => ({
            ...room,
            fixtures: room.fixtures.map((fixture) =>
              fixture.kind === "leds_band" && fixture.id === element.id ? { ...fixture, angle } : fixture,
            ),
          })).catch(() => {});
        }}
      />
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const values = {
            position: fixtureVector(fields, "position"),
            length: Number(fields.get("length")),
            roll: Number(fields.get("roll")),
          };
          void save((room) => ({
            ...room,
            fixtures: room.fixtures.map((fixture) =>
              fixture.kind === "leds_band" && fixture.id === element.id ? { ...fixture, ...values } : fixture,
            ),
          })).catch(() => {});
        }}
      >
        <PlacementFields position={element.position} />
        <FixtureNumber name="length" label="Bar length (m)" value={element.length} min={0.01} max={30} />
        <FixtureNumber name="roll" label="Bar roll (°)" value={element.roll} />
        <Button type="submit" size="sm" loading={saving}>
          Save placement
        </Button>
      </form>
    </RoomElementEditor>
  );
}

export function LedCountField() {
  return (
    <label className="block space-y-1 text-xs">
      LED count
      <Input name="count" type="number" min={1} max={4096} step={1} defaultValue={180} required />
    </label>
  );
}
