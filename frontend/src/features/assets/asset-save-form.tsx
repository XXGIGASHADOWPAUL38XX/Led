import { useId } from "react";
import type { TemplateMetadata } from "@/api/template";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type AssetKind = "nodes" | "offline" | "rooms" | "players";
export type RoomOption = { id: string; name: string };

export function AssetSaveForm({
  kind,
  metadata,
  rooms,
  disabled,
  onSave,
  onCancel,
}: {
  kind: AssetKind;
  metadata: TemplateMetadata;
  rooms: readonly RoomOption[];
  disabled: boolean;
  onSave: (metadata: TemplateMetadata) => void;
  onCancel: () => void;
}) {
  const id = useId();
  return (
    <form
      aria-label={`Save ${kind}`}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const optional = (key: string) => String(data.get(key) ?? "").trim() || null;
        onSave({
          name: String(data.get("name")).trim(),
          author: optional("author"),
          genre: kind === "players" ? null : optional("genre"),
          roomId: kind === "nodes" || kind === "players" ? optional("roomId") : null,
          description: metadata.description,
        });
      }}
    >
      <fieldset disabled={disabled} className="space-y-4">
        {(kind === "players" ? (["name", "author"] as const) : (["name", "author", "genre"] as const)).map((field) => (
          <label key={field} htmlFor={`${id}-${field}`} className="block space-y-1.5 text-xs font-medium">
            <span>{field[0].toUpperCase() + field.slice(1)}</span>
            <Input
              id={`${id}-${field}`}
              name={field}
              defaultValue={metadata[field] ?? ""}
              required={field === "name"}
              pattern={field === "name" ? ".*\\S.*" : undefined}
              autoFocus={field === "name"}
            />
          </label>
        ))}
        {(kind === "nodes" || kind === "players") && (
          <div className="space-y-1.5 text-xs">
            <label htmlFor={`${id}-room`}>Room</label>
            <Select name="roomId" defaultValue={metadata.roomId ?? undefined} required>
              <SelectTrigger id={`${id}-room`} className="w-full">
                <SelectValue placeholder="Choose a room" />
              </SelectTrigger>
              <SelectContent>
                {rooms.map((room) => (
                  <SelectItem key={room.id} value={room.id}>
                    {room.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" loading={disabled}>
            Save file
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
