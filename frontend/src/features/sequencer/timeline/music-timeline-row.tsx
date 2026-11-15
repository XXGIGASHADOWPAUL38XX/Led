import { useState, type DragEvent } from "react";
import { draggedTemplate, isTemplateDrag } from "@/features/player/templates/template-drag";
import { useTemplateAssignment } from "../editor/use-template-assignment";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import type { ShowProject, ShowTrack } from "@/api/sequencer";
import { formatTime } from "@/features/player/format-time";
import { TimelineScale } from "../models/timeline-scale";
import { useSequencer, useSequencerEditor, useShowStatus, useReadyTracks } from "../sequencer-context";
import { TemplateClipItem } from "./template-clip-item";

export function MusicTimelineRow({
  project,
  track,
  index,
  offset,
  scale,
  roomId,
  report,
}: {
  project: ShowProject;
  track: ShowTrack;
  index: number;
  offset: number;
  scale: TimelineScale;
  roomId: string;
  report: (error: string) => void;
}) {
  const store = useSequencer(),
    editor = useSequencerEditor(),
    status = useShowStatus();
  const assign = useTemplateAssignment(report);
  const [dropTime, setDropTime] = useState<number | null>(null);
  const dropPosition = (event: DragEvent<HTMLDivElement>) =>
    scale.time(event.clientX - event.currentTarget.getBoundingClientRect().left) - offset;
  const ready = useReadyTracks().includes(track.id);
  const reorder = (delta: number) => {
    const tracks = [...project.tracks];
    const moved = tracks.splice(index, 1)[0];
    tracks.splice(index + delta, 0, moved);
    void store.save({ ...project, tracks });
  };
  return (
    <div
      data-music-row={track.id}
      className="grid h-[76px] border-b border-border"
      style={{
        gridTemplateColumns: "var(--sequencer-sidebar-width) 1fr",
        contentVisibility: "auto",
        containIntrinsicSize: "auto 76px",
      }}
    >
      <div
        data-music-label
        className="sticky left-0 z-10 flex min-w-0 items-center gap-1 border-r border-border bg-card px-2"
      >
        <div className="min-w-0 flex-1">
          <Button
            variant="ghost"
            className="block w-full truncate px-1 text-left"
            title={track.title}
            onClick={() => {
              void store.control("seek", { positionMs: offset });
            }}
          >
            {track.title}
          </Button>
          <p className="truncate px-1 text-2xs text-muted-foreground">
            {track.artist} · {formatTime(track.durationMs / 1000)}
            {!ready && " · Audio unavailable or preparing"}
          </p>
        </div>
        <div className="grid grid-cols-2">
          <IconButton
            label={`Move ${track.title} earlier`}
            size="inline"
            disabled={index === 0 || status.disabled}
            onClick={() => reorder(-1)}
          >
            <ArrowUp className="size-3" />
          </IconButton>
          <IconButton
            label={`Move ${track.title} later`}
            size="inline"
            disabled={index === project.tracks.length - 1 || status.disabled}
            onClick={() => reorder(1)}
          >
            <ArrowDown className="size-3" />
          </IconButton>
          <IconButton
            label={`Assign template to ${track.title}`}
            size="inline"
            disabled={!project.templates.length || status.disabled || !roomId}
            onClick={() => editor.editClip({ clipId: null, occurrenceId: track.id })}
          >
            <Plus className="size-3" />
          </IconButton>
          <IconButton
            label={`Remove ${track.title} occurrence`}
            size="inline"
            disabled={status.disabled}
            onClick={() => {
              void store.save({
                ...project,
                tracks: project.tracks.filter((item) => item.id !== track.id),
                clips: project.clips.filter((clip) => clip.occurrenceId !== track.id),
              });
            }}
          >
            <X className="size-3" />
          </IconButton>
        </div>
      </div>
      <div
        className="relative overflow-hidden bg-background/40"
        data-template-lane
        aria-label={`Template lane for ${track.title}`}
        onDragOver={(event) => {
          if (!isTemplateDrag(event.dataTransfer) || status.disabled || !roomId) return;
          event.preventDefault();
          const time = dropPosition(event);
          const valid = time >= 0 && time < track.durationMs;
          event.dataTransfer.dropEffect = valid ? "copy" : "none";
          setDropTime(valid ? time : null);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTime(null);
        }}
        onDrop={(event) => {
          if (!isTemplateDrag(event.dataTransfer)) return;
          event.preventDefault();
          setDropTime(null);
          const id = draggedTemplate(event.dataTransfer);
          if (id && !status.disabled) void assign(id, track.id, roomId, dropPosition(event));
        }}
        onDoubleClick={(event) => {
          if (event.target === event.currentTarget && project.templates.length)
            editor.editClip({ clipId: null, occurrenceId: track.id });
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 bg-primary/5"
          style={{ left: scale.x(offset), width: scale.x(track.durationMs) }}
        />
        {dropTime !== null && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 z-20 border-l-2 border-primary"
            style={{ left: scale.x(offset + dropTime) }}
          />
        )}
        {project.clips
          .filter((clip) => clip.roomId === roomId && clip.occurrenceId === track.id)
          .map((clip) => (
            <TemplateClipItem
              key={clip.id}
              project={project}
              clip={clip}
              offset={offset}
              scale={scale}
              report={report}
            />
          ))}
      </div>
    </div>
  );
}
