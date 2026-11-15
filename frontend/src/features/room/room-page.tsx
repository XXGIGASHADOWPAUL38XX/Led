import { Canvas } from "@react-three/fiber";
import { ArrowLeft } from "lucide-react";
import { Link, Navigate, useLocation } from "react-router";
import { RoomTemplateControls } from "./editor/room-template-controls";
import { RoomElementsPanel } from "./editor/room-elements-panel";
import { useRoom } from "./room-context";
import { RoomProvider } from "./room-provider";
import { RoomScene } from "./scene/room-scene";
import { useRoomCatalog } from "./use-room-catalog";

function RoomView({ roomId }: { roomId: string }) {
  const { elements } = useRoom();
  const catalog = useRoomCatalog();
  const name = catalog.data?.find((room) => room.id === roomId)?.name ?? roomId;
  return (
    <main className="flex min-h-screen flex-col gap-5 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-sm font-semibold">Festival room</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {name} ·{" "}
            {elements.length
              ? `${elements.length} LED band${elements.length === 1 ? "" : "s"}`
              : "no LED fixtures placed"}
          </p>
        </div>
        <RoomTemplateControls key={roomId} roomId={roomId} workspace />
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="size-3.5" />
          Back to workspace
        </Link>
      </header>
      <div className="flex flex-1 flex-col gap-5 lg:flex-row">
        <RoomElementsPanel />
        <section
          aria-label="Festival room preview"
          className="h-[75vh] min-h-80 flex-1 overflow-hidden rounded-xl border border-border bg-background"
        >
          <Canvas
            frameloop="demand"
            dpr={[1, 1.5]}
            camera={{ position: [15, 9, 17], fov: 50, near: 0.1, far: 80 }}
            gl={{ antialias: false, alpha: false, powerPreference: "high-performance" }}
            fallback={
              <p role="status" className="p-6 text-sm text-muted-foreground">
                A browser with WebGL is required for the room preview.
              </p>
            }
          >
            <RoomScene />
          </Canvas>
        </section>
      </div>
      <p className="text-xs text-muted-foreground">Drag to orbit · Right-drag to pan · Scroll to zoom</p>
    </main>
  );
}

export default function RoomPage() {
  const { hash } = useLocation();
  if (!hash) return <Navigate to="/room#default" replace />;
  const roomId = hash.slice(1);
  return (
    <RoomProvider key={roomId} roomId={roomId}>
      <RoomView roomId={roomId} />
    </RoomProvider>
  );
}
