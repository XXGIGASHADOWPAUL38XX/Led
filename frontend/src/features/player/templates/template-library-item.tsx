import { useSequencer } from "@/features/sequencer/sequencer-context";
import { GripVertical, Plus } from "lucide-react";
import type { TemplateEntry } from "@/api/template";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useNavigate } from "react-router";
import { nodeTemplateUrl } from "@/api/node-document";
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
  const navigate = useNavigate();
  const store = useSequencer();
  const open = () =>
    navigate(nodeTemplateUrl(entry.metadata.name, "online", { playerId: store.playerId ?? undefined }), {
      state: { nodeTemplate: { kind: "library", id: entry.id, roomId: entry.metadata.roomId } },
    });
  return (
    <li className="flex items-center rounded-lg border border-border bg-card">
      <Button
        variant="ghost"
        draggable={!disabled}
        aria-label={`Open ${entry.metadata.name}`}
        title={entry.metadata.description ?? "Double-click to open the node template"}
        className="h-auto min-w-0 flex-1 cursor-grab justify-start gap-2 px-2 py-3 text-left active:cursor-grabbing"
        onClick={(event) => {
          if (event.detail === 0) open();
        }}
        onDoubleClick={open}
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
      </Button>
      <IconButton
        label={`Assign ${entry.metadata.name}`}
        disabled={disabled}
        onClick={onAssign}
        className="mr-1 shrink-0"
      >
        <Plus />
      </IconButton>
    </li>
  );
}
