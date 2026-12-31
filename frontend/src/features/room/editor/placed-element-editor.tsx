import { Button } from "@/components/ui/button";
import type {
  DeviceFixtureElement,
  ProfileFixtureElement,
  ScenicRoomElement,
  VideoPanelElement,
} from "../elements/main/fixture-elements";
import { useRoomEditor } from "../room-context";
import { FixtureNumber, PlacementFields } from "./placement-fields";
import { fixtureVector } from "./placement-values";
import { RoomElementEditor } from "./room-element-editor";

export function PlacedElementEditor({
  element,
}: {
  element: DeviceFixtureElement | ProfileFixtureElement | ScenicRoomElement | VideoPanelElement;
}) {
  const { save, saving } = useRoomEditor();
  const { fixture } = element;
  const size = "size" in fixture ? fixture.size : undefined;
  return (
    <RoomElementEditor element={element} title={fixture.name}>
      {element.family === "profile" && (
        <p className="text-xs text-muted-foreground">
          {element.fixture.manufacturer} · {element.fixture.mode.name}
        </p>
      )}
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const placement = {
            position: fixtureVector(fields, "position"),
            rotation: fixtureVector(fields, "rotation"),
          };
          void save((room) => {
            if (element.family === "scenery") {
              const updated = {
                ...element.fixture,
                ...placement,
                size: fixtureVector(fields, "size"),
                rotationSpeed: Number(fields.get("rotationSpeed") ?? element.fixture.rotationSpeed),
              };
              return { ...room, scenery: room.scenery.map((item) => (item.id === fixture.id ? updated : item)) };
            }
            const updated =
              element.family === "video"
                ? {
                    ...element.fixture,
                    ...placement,
                    size: fixtureVector(fields, "size"),
                    rows: Number(fields.get("rows")),
                    columns: Number(fields.get("columns")),
                  }
                : element.family === "device"
                  ? { ...element.fixture, ...placement, intensity: Number(fields.get("intensity")) }
                  : { ...element.fixture, ...placement };
            return { ...room, fixtures: room.fixtures.map((item) => (item.id === fixture.id ? updated : item)) };
          }).catch(() => {});
        }}
      >
        <PlacementFields position={fixture.position} rotation={fixture.rotation} size={size} />
        {element.family === "scenery" && element.kind === "rotating_booth" && (
          <FixtureNumber
            name="rotationSpeed"
            label="Rotation (°/s)"
            value={element.fixture.rotationSpeed}
            min={-60}
            max={60}
          />
        )}
        {element.family === "video" && (
          <div className="grid grid-cols-2 gap-2">
            <FixtureNumber name="rows" label="Pixel rows" value={element.fixture.rows} min={1} max={128} step={1} />
            <FixtureNumber
              name="columns"
              label="Pixel columns"
              value={element.fixture.columns}
              min={1}
              max={128}
              step={1}
            />
          </div>
        )}
        {element.family === "device" && (
          <FixtureNumber name="intensity" label="Max output" value={element.fixture.intensity} min={0} max={10} />
        )}
        <Button type="submit" size="sm" loading={saving}>
          Save element
        </Button>
      </form>
    </RoomElementEditor>
  );
}
