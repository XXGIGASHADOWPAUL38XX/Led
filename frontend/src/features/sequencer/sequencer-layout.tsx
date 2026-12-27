import { useState, type CSSProperties } from "react";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { ProjectControls } from "./editor/project-controls";
import { TemplateLibraryPanel } from "@/features/player/templates/template-library-panel";
import { OfflinePipelinePanel } from "@/features/player/offline-pipeline/offline-pipeline-panel";
import { TemplateTargetDialog } from "@/features/player/templates/template-target-dialog";
import { useTemplateAssignment } from "./editor/use-template-assignment";
import { RoomTabs } from "./editor/room-tabs";
import { ClipEditDialog } from "./editor/clip-edit-dialog";
import { TimelineEditor } from "./timeline/timeline-editor";
import { RoomPreview } from "./playback/room-preview";
import { PlaylistPanel } from "@/features/player/playlists/playlist-panel";
import { TransportBar } from "./playback/transport-bar";
import { useShowStatus, useShowProject, useSequencerEditor } from "./sequencer-context";
import { useBackendStatus } from "@/api/hooks";

export function SequencerLayout() {
  const [sidebar, setSidebar] = useState(240),
    [preview, setPreview] = useState(() => Math.max(280, Math.round(window.innerHeight * 0.52)));
  const status = useShowStatus(),
    backend = useBackendStatus();
  const project = useShowProject(),
    editor = useSequencerEditor();
  const [selectedTemplate, selectTemplate] = useState<string | null>(null);
  const [assignmentError, report] = useState("");
  const assign = useTemplateAssignment(report);
  const room = project?.rooms.find((room) => room.id === editor.roomId) ?? project?.rooms[0];
  return (
    <main
      className="flex h-dvh min-h-[580px] flex-col overflow-hidden bg-background text-foreground"
      style={{ "--sequencer-sidebar-width": `${sidebar}px` } as CSSProperties}
    >
      <ProjectControls />
      {backend.connection !== "connected" && (
        <p role="status" className="border-b border-border px-3 py-1 text-xs text-muted-foreground">
          Connecting to backend…
        </p>
      )}
      {status.error && (
        <p role="alert" className="text-destructive border-b border-border px-3 py-2 text-xs">
          {status.error}
        </p>
      )}
      <div
        className="relative grid shrink-0"
        style={{ gridTemplateColumns: `${sidebar}px minmax(0,1fr)`, height: preview }}
      >
        <TemplateLibraryPanel
          roomId={project?.roomId ?? ""}
          disabled={status.disabled || !project?.tracks.length || !room}
          onAssign={selectTemplate}
          help={!project?.tracks.length ? "Import music to assign templates." : undefined}
        />
        <div className="flex min-h-0 flex-col overflow-hidden">
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(4rem,1fr)_minmax(7rem,1.3fr)] lg:grid-cols-[minmax(0,1fr)_clamp(15rem,28vw,23rem)] lg:grid-rows-1">
            <RoomPreview />
            <PlaylistPanel />
          </div>
          <TransportBar />
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-1" style={{ left: sidebar - 2 }}>
          <ResizeHandle
            orientation="vertical"
            label="Resize template library"
            className="pointer-events-auto h-full"
            onResize={(delta) =>
              setSidebar((value) => Math.max(160, Math.min(window.innerWidth * 0.45, value + delta)))
            }
          />
        </div>
      </div>
      <ResizeHandle
        orientation="horizontal"
        label="Resize preview"
        onResize={(delta) => setPreview((value) => Math.max(220, Math.min(window.innerHeight - 260, value + delta)))}
      />
      <div className="grid min-h-0 flex-1 grid-cols-[var(--sequencer-sidebar-width)_minmax(0,1fr)]">
        <OfflinePipelinePanel />
        <TimelineEditor />
      </div>
      <RoomTabs />
      {assignmentError && (
        <p role="alert" className="text-destructive p-2 text-xs">
          {assignmentError}
        </p>
      )}
      {selectedTemplate && project && room && (
        <TemplateTargetDialog
          busy={status.busy}
          tracks={project.tracks}
          room={room.name}
          disabled={status.disabled}
          onClose={() => selectTemplate(null)}
          onAssign={(occurrenceId, startMs) => assign(selectedTemplate, occurrenceId, room.id, startMs)}
        />
      )}
      <ClipEditDialog />
    </main>
  );
}
