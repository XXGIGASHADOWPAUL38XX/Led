import { Button } from "@/components/ui/button";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus, useGraph, useGraphEpoch } from "@/api/hooks";
import { Link, useLocation } from "react-router";
import { ReactFlowProvider } from "@xyflow/react";
import { WorkspaceConnections } from "./workspace-connections";
import { JevControls } from "../generation/jev-controls";
import { WorkspaceCanvas, type CanvasHandle } from "./workspace-canvas";
import { AddNodeDialog } from "../nodes/add-node-dialog";
import { MappedAddNodeDialog } from "../nodes/map-subgraph-card";
import { isDialogOpen, isTyping } from "./shortcuts";
import { CatalogContext } from "../catalog/catalog-context";
import { useCatalogQuery } from "../catalog/use-catalog-query";
import { playerContext } from "@/api/node-document";
import { RoomStreamTransport } from "../sequencer/playback/room-stream-transport";

export function LiveWorkspace({
  title,
  templateControls,
  modeLink,
  extraControls,
}: {
  title: string;
  templateControls: ReactNode;
  modeLink?: ReactNode;
  extraControls?: ReactNode;
}) {
  const backend = useBackend();
  const roomOnly = playerContext(useLocation().search).roomOnly;
  const status = useBackendStatus();
  const snapshot = useGraph();
  const graphEpoch = useGraphEpoch();
  const catalog = useCatalogQuery();
  const canvas = useRef<CanvasHandle>(null);
  const [adding, setAdding] = useState<{ groupId?: string; position: [number, number] } | null>(null);
  const [arranging, setArranging] = useState(false);
  useEffect(() => {
    const begin = () => backend.beginAction();
    const key = (event: KeyboardEvent) => {
      begin();
      if (isDialogOpen() || isTyping()) return;
      if (event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        if (backend.status.connection === "connected" && canvas.current)
          setAdding(canvas.current.focusedMapInsertion() ?? { position: canvas.current.insertionPosition() });
        return;
      }
      if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (backend.status.canUndo) void backend.graph.undo();
      }
    };
    window.addEventListener("pointerdown", begin, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", begin, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [backend]);
  const connected = status.connection === "connected";
  const roomId = snapshot?.roomId;
  const offline = backend.workspace === "offline";
  async function arrange() {
    const current = canvas.current;
    if (!current) return;
    setArranging(true);
    try {
      await current.arrange();
    } finally {
      setArranging(false);
    }
  }
  return (
    <CatalogContext value={catalog ?? null}>
      <section
        aria-label={offline ? "Offline workspace" : "Live backend workspace"}
        className="flex min-h-0 flex-1 flex-col"
      >
        <header className="flex shrink-0 items-center gap-2 overflow-x-auto px-3 py-2 whitespace-nowrap sm:px-4">
          <h1 className="mr-2 min-w-0 shrink-0 text-sm font-semibold">{title}</h1>
          {templateControls}
          {modeLink}
          <Button
            variant="outline"
            loading={arranging}
            disabled={!connected || !catalog || !snapshot?.nodes.some((node) => !node.workspaceSide)}
            onClick={() => void arrange()}
          >
            Arrange nodes
          </Button>
          <div className="flex flex-1 justify-end gap-2">
            <Button
              variant="outline"
              disabled={!connected || !status.canUndo}
              onClick={() => void backend.graph.undo()}
            >
              Undo ⌘Z
            </Button>
            <Button
              disabled={!connected || !catalog || !snapshot}
              onClick={() => {
                if (canvas.current) setAdding({ position: canvas.current.insertionPosition() });
              }}
            >
              Add node ⌃A
            </Button>
          </div>
        </header>
        {extraControls}
        {adding &&
          catalog &&
          (adding.groupId ? (
            <MappedAddNodeDialog groupId={adding.groupId} position={adding.position} onClose={() => setAdding(null)} />
          ) : (
            <AddNodeDialog position={adding.position} onClose={() => setAdding(null)} />
          ))}
        {status.connection !== "connected" && (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            Start Python with <code>.venv/bin/python -m backend.api.server</code>.
          </p>
        )}
        {status.error && (
          <p
            role="alert"
            className="mx-3 mb-2 rounded border border-rose-400/20 bg-rose-400/5 p-2 text-xs text-rose-300"
          >
            {status.error}
          </p>
        )}
        {snapshot && catalog && (
          // A new graph (loaded template, generated graph, reconnection) starts a fresh canvas: node state,
          // selection, viewport and automatic layout.
          <ReactFlowProvider key={graphEpoch}>
            <WorkspaceCanvas ref={canvas} graph={snapshot.graph} descriptors={snapshot.nodes} />
          </ReactFlowProvider>
        )}
        <footer className="mt-auto flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 bg-card px-3 py-2 sm:px-4">
          {roomId && !roomOnly && <RoomStreamTransport key={roomId} roomId={roomId} />}
          <nav aria-label="Workspace tools" className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            {!offline && <JevControls />}
            {snapshot && <WorkspaceConnections snapshot={snapshot} />}
            {!offline && (
              <Link
                className="rounded text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                to={`/room#${encodeURIComponent(roomId ?? "default")}`}
              >
                Room preview
              </Link>
            )}
            {!offline && !roomId && (
              <Link
                className="rounded text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                to="/player"
              >
                Open player
              </Link>
            )}
          </nav>
        </footer>
      </section>
    </CatalogContext>
  );
}
