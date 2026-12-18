import { Link } from "react-router";
import { Undo2 } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { PlayerTemplateControls } from "@/features/player/player-template-controls";
import { useSequencer, useShowProject, useShowStatus } from "../sequencer-context";
import { PlaylistPanel } from "./playlist-panel";

export function ProjectControls() {
  const store = useSequencer(),
    project = useShowProject(),
    status = useShowStatus();
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
      <Link
        to="/node/online"
        className="mr-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        Workspace
      </Link>
      <h1 className="mr-auto text-sm font-semibold">{project?.name ?? "Show editor"}</h1>
      <PlaylistPanel />
      <PlayerTemplateControls />
      <IconButton
        label="Undo show edit"
        disabled={!store.snapshot?.canUndo || status.disabled}
        onClick={() => {
          void store.undo();
        }}
      >
        <Undo2 />
      </IconButton>
    </header>
  );
}
