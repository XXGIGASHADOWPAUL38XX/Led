import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useTemplateLibrary } from "@/features/templates/use-template-library";
import { TemplateLibraryItem } from "./template-library-item";

export function TemplateLibraryPanel({
  disabled,
  onAssign,
  help,
  roomId,
}: {
  disabled: boolean;
  onAssign: (id: string) => void;
  help?: string;
  roomId: string;
}) {
  const [search, setSearch] = useState("");
  const id = useId();
  const library = useTemplateLibrary();
  const query = search.trim().toLowerCase();
  const entries = (library.data ?? [])
    .filter((entry) => entry.metadata.roomId === roomId)
    .filter((entry) =>
      [entry.id, entry.metadata.name, entry.metadata.genre, entry.metadata.author, entry.metadata.description].some(
        (value) => value?.toLowerCase().includes(query),
      ),
    );
  return (
    <aside aria-label="Template library" className="flex min-h-0 min-w-0 flex-col border-r border-border bg-card/40">
      <div className="space-y-2 border-b border-border p-3">
        <h2 className="text-xs font-semibold">Templates</h2>
        <label htmlFor={id} className="sr-only">
          Search templates
        </label>
        <Input
          id={id}
          type="search"
          placeholder="Search templates…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <p className="text-2xs text-muted-foreground">
          {help ?? "Drag onto music · Double-click to edit nodes · + to assign."}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {library.isPending && (
          <p role="status" className="p-2 text-xs text-muted-foreground">
            Loading templates…
          </p>
        )}
        {library.error && (
          <p role="alert" className="text-destructive p-2 text-xs">
            {library.error.message}
          </p>
        )}
        {library.data && !entries.length && (
          <p role="status" className="p-2 text-xs text-muted-foreground">
            {query
              ? "No matching templates in this room."
              : "No templates assigned to this room. Load a template in the workspace, then save it with this room selected."}
          </p>
        )}
        <ul aria-label="Saved templates" className="space-y-2">
          {entries.map((entry) => (
            <TemplateLibraryItem key={entry.id} entry={entry} disabled={disabled} onAssign={() => onAssign(entry.id)} />
          ))}
        </ul>
      </div>
    </aside>
  );
}
