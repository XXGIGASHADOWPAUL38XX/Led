import { RoomElementView } from "../room-element-view";
import { useRoom, useRoomEditor } from "../room-context";
import { FixtureGroupsEditor } from "./fixture-groups-editor";
import { AddRoomElement } from "./add-room-element";

export function RoomElementsPanel() {
  const { elements, previewLighting } = useRoom();
  const { setPreviewLighting } = useRoomEditor();
  return (
    <aside
      aria-label="Room elements"
      className="space-y-4 rounded-xl border border-border bg-card/50 p-4 lg:max-h-[75vh] lg:w-72 lg:shrink-0 lg:overflow-y-auto"
    >
      <h2 className="text-sm font-semibold">Room elements</h2>
      <AddRoomElement />
      <FixtureGroupsEditor />
      {elements.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={previewLighting}
            onChange={(event) => setPreviewLighting(event.currentTarget.checked)}
          />
          Lighting preview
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
