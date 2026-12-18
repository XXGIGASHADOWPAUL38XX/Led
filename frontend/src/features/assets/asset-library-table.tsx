import type { TemplateEntry } from "@/api/template";
import { Button } from "@/components/ui/button";
import { Table } from "@/components/ui/table";
import type { AssetKind, RoomOption } from "./asset-save-form";

export function AssetLibraryTable({
  kind,
  entries,
  selectedId,
  onSelect,
  disabled,
  rooms,
}: {
  kind: AssetKind;
  entries: readonly TemplateEntry[];
  selectedId: string;
  onSelect: (id: string) => void;
  disabled: boolean;
  rooms: readonly RoomOption[];
}) {
  return (
    <Table aria-label={`${kind} library`} containerClassName="max-h-64">
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Author</th>
          {kind !== "players" && <th scope="col">Genre</th>}
          {(kind === "nodes" || kind === "players") && <th scope="col">Room</th>}
        </tr>
      </thead>
      <tbody>
        {entries.map(({ id, metadata }) => (
          <tr key={id} className={id === selectedId ? "bg-primary/10" : "hover:bg-muted-foreground/5"}>
            <td>
              <Button
                variant="link"
                size="inline"
                disabled={disabled}
                aria-pressed={id === selectedId}
                onClick={() => onSelect(id)}
              >
                {metadata.name}
              </Button>
            </td>
            <td>{metadata.author ?? "—"}</td>
            {kind !== "players" && <td>{metadata.genre ?? "—"}</td>}
            {(kind === "nodes" || kind === "players") && (
              <td>{rooms.find((room) => room.id === metadata.roomId)?.name ?? metadata.roomId ?? "Choose on load"}</td>
            )}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
