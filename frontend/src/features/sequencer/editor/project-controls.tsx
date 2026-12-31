import { Link, useNavigate } from "react-router";
import { useState } from "react";
import { useBackend } from "@/api/backend-context";
import { initializeNodeTemplate } from "@/api/initialize-node-template";
import { nodeTemplateUrl } from "@/api/node-document";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/features/auth/sign-out-button";
import { Undo2 } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { DmxOutputControls } from "./dmx-output-controls";
import { PlayerTemplateControls } from "@/features/player/player-template-controls";
import { useSequencer, useShowProject, useShowStatus } from "../sequencer-context";

export function ProjectControls() {
  const store = useSequencer(),
    project = useShowProject(),
    status = useShowStatus();
  const backend = useBackend();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function initialize() {
    const room = project?.rooms[0];
    if (!room) return;
    const context = { playerId: store.playerId ?? undefined };
    setPending(true);
    setError("");
    try {
      const metadata = await initializeNodeTemplate(backend, room, context);
      navigate(nodeTemplateUrl(metadata.name, "online", context));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not initialize template");
    } finally {
      setPending(false);
    }
  }
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
      <Link
        to="/node/online"
        className="mr-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        Workspace
      </Link>
      <h1 className="mr-auto text-sm font-semibold">{project?.name ?? "Show editor"}</h1>
      <Button variant="outline" disabled={status.disabled} loading={pending} onClick={() => void initialize()}>
        Init template
      </Button>
      {error && (
        <span role="alert" className="text-destructive text-xs">
          {error}
        </span>
      )}
      <PlayerTemplateControls />
      {project?.rooms[0]?.fixtures.some(({ kind }) => kind === "gdtf") && (
        <DmxOutputControls roomId={project.rooms[0].id} playerId={store.playerId} />
      )}
      <SignOutButton />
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
