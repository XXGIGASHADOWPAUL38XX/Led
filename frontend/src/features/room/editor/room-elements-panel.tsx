import { roomElementRegistry } from "../element-registry";
import { useRoom } from "../room-context";

export function RoomElementsPanel() {
  const { elements } = useRoom();
  return (
    <aside
      aria-label="Room elements"
      className="space-y-4 rounded-xl border border-border bg-card/50 p-4 lg:w-64 lg:shrink-0"
    >
      <h2 className="text-sm font-semibold">Room elements</h2>
      {elements.length ? (
        <ul aria-label="Room elements" className="space-y-3">
          {elements.map((element) => {
            const Editor = roomElementRegistry[element.kind].Editor;
            return <Editor key={element.id} element={element} />;
          })}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Add an LEDs node in the workspace to place a band here.</p>
      )}
    </aside>
  );
}
