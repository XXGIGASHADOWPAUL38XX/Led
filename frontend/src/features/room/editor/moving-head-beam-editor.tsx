import { useContext } from "react";
import { Button } from "@/components/ui/button";
import { BeamPreviewContext } from "../beam-preview-context";
import type { OpticalFixtureElement, OpticalFixture } from "../elements/main/fixture-elements";
import { useRoomEditor } from "../room-context";
import { RoomElementEditor } from "./room-element-editor";

import { FixtureNumber, PlacementFields } from "./placement-fields";
import { fixtureVector } from "./placement-values";

export function MovingHeadBeamEditor({ element }: { element: OpticalFixtureElement }) {
  const fixture = element.fixture;
  const { save, saving, visibleFixtures } = useRoomEditor();
  const { preview, setPreview } = useContext(BeamPreviewContext)!;
  const testing = preview?.id === fixture.id ? preview : null;
  return (
    <RoomElementEditor element={element} title={fixture.name}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const updated: OpticalFixture = {
            ...fixture,
            position: fixtureVector(fields, "position"),
            rotation: fixtureVector(fields, "rotation"),
            beamWidth: Number(fields.get("width")),
            intensity: Number(fields.get("intensity")),
          };
          void save((room) => ({
            ...room,
            fixtures: room.fixtures.map((item) => (item.id === fixture.id ? updated : item)),
          })).catch(() => {});
        }}
      >
        <PlacementFields position={fixture.position} rotation={fixture.rotation} />
        <FixtureNumber name="width" label="Beam width (°)" value={fixture.beamWidth} min={0.25} max={75} />
        <FixtureNumber name="intensity" label="Max intensity" value={fixture.intensity} min={0} max={10} />
        <Button type="submit" size="sm" loading={saving}>
          Save fixture
        </Button>
      </form>
      <Button
        variant="outline"
        size="sm"
        disabled={!visibleFixtures.has(fixture.id)}
        aria-pressed={Boolean(testing)}
        onClick={() => setPreview(testing ? null : { id: fixture.id, pan: 0, tilt: 0 })}
      >
        Test beam
      </Button>
      {testing && (
        <div className="space-y-2">
          <label className="block text-xs text-muted-foreground">
            Test pan · {testing.pan}°
            <input
              type="range"
              className="w-full"
              min={-180}
              max={180}
              value={testing.pan}
              onChange={(event) => setPreview({ ...testing, pan: event.currentTarget.valueAsNumber })}
            />
          </label>
          <label className="block text-xs text-muted-foreground">
            Test tilt · {testing.tilt}°
            <input
              type="range"
              className="w-full"
              min={-135}
              max={135}
              value={testing.tilt}
              onChange={(event) => setPreview({ ...testing, tilt: event.currentTarget.valueAsNumber })}
            />
          </label>
        </div>
      )}
    </RoomElementEditor>
  );
}
