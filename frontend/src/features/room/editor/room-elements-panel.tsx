import { RoomElementView } from "../room-element-view";
import { Switch } from "@/components/ui/switch";
import { useRoom, useRoomEditor } from "../room-context";
import { FixtureGroupsEditor } from "./fixture-groups-editor";
import { FixtureManager } from "../fixture-manager/fixture-manager";
import { AddRoomElement } from "./add-room-element";

export function RoomElementsPanel() {
  const { elements } = useRoom();
  const { room, save, saving } = useRoomEditor();
  const grouped = new Set(room?.fixtureGroups.flatMap((group) => group.fixtureIds));
  return (
    <aside
      aria-label="Room elements"
      className="space-y-4 rounded-xl border border-border bg-card/50 p-4 lg:max-h-[75vh] lg:w-72 lg:shrink-0 lg:overflow-y-auto"
    >
      <h2 className="text-sm font-semibold">Room elements</h2>
      <div className="flex flex-wrap gap-2">
        <FixtureManager />
        <AddRoomElement />
      </div>
      {room && (
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          Open-air venue
          <Switch
            checked={room.environment === "outdoor"}
            disabled={saving}
            onCheckedChange={(open) => {
              void save((current) => ({ ...current, environment: open ? "outdoor" : "indoor" })).catch(() => {});
            }}
          />
        </label>
      )}
      <FixtureGroupsEditor />
      {room?.fixtures.some((fixture) => !grouped.has(fixture.id)) && (
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {grouped.size ? "Show ungrouped lighting" : "Show lighting"}
          <Switch
            checked={room.previewLighting}
            disabled={saving}
            onCheckedChange={(previewLighting) => {
              void save((current) => ({
                ...current,
                previewLighting,
                fixtureGroups: current.fixtureGroups.map((group) => ({
                  ...group,
                  previewLighting: group.previewLighting ?? current.previewLighting,
                })),
              })).catch(() => {});
            }}
          />
        </label>
      )}
      {elements.length ? (
        <ul aria-label="Room elements" className="space-y-3">
          {elements.map((element) => (
            <RoomElementView key={element.id} element={element} view="Editor" />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No elements in this room yet.</p>
      )}
    </aside>
  );
}
