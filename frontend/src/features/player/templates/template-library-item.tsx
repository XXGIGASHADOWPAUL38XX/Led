import { GripVertical, Plus } from "lucide-react";
import type { TemplateEntry } from "@/api/template";
import { Button } from "@/components/ui/button";
import { TEMPLATE_DRAG_TYPE } from "./template-drag";

export function TemplateLibraryItem({
  entry,
  disabled,
  onAssign,
}: {
  entry: TemplateEntry;
  disabled: boolean;
  onAssign: () => void;
}) {
  return (
    <li>
      <Button
        variant="ghost"
        draggable={!disabled}
        disabled={disabled}
        aria-label={`Assign ${entry.metadata.name}`}
        title={entry.metadata.description ?? "Drag onto music or choose a music row"}
        className="h-auto w-full cursor-grab justify-start gap-2 rounded-lg border border-border bg-card px-2 py-3 text-left active:cursor-grabbing"
        onClick={onAssign}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "copy";
          event.dataTransfer.setData(TEMPLATE_DRAG_TYPE, entry.id);
        }}
      >
        <GripVertical aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs">{entry.metadata.name}</span>
          <span className="block truncate text-2xs text-muted-foreground">
            {[entry.metadata.genre, entry.metadata.author].filter(Boolean).join(" · ") || entry.id}
          </span>
        </span>
        <Plus aria-hidden className="shrink-0 text-muted-foreground" />
      </Button>
    </li>
  );
}
