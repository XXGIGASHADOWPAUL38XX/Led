import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { draggedTemplate, isTemplateDrag } from "@/features/player/templates/template-drag";
import { useTemplateAssignment } from "../editor/use-template-assignment";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import type { ShowProject, ShowTrack } from "@/api/sequencer";
import { formatTime } from "@/features/player/format-time";
import { TimelineScale } from "../models/timeline-scale";
import {
  useOfflineTimingRevision,
  useSequencer,
  useSequencerEditor,
  useShowStatus,
  useReadyTracks,
} from "../sequencer-context";
import { TemplateClipItem } from "./template-clip-item";
import { MusicGridLayer } from "./music-grid-layer";
import { sectionAt, type TimeRange } from "./music-grid";

const emptyStarts: readonly number[] = [];
const trackControl = "size-5 p-0 text-foreground/45 hover:text-foreground [&_svg]:size-3";

export function MusicTimelineRow({
  project,
  track,
  index,
  offset,
  scale,
  viewportLeft,
  viewportWidth,
  roomId,
  report,
}: {
  project: ShowProject;
  track: ShowTrack;
  index: number;
  offset: number;
  scale: TimelineScale;
  viewportLeft: number;
  viewportWidth: number;
  roomId: string;
  report: (error: string) => void;
}) {
  const store = useSequencer(),
    editor = useSequencerEditor(),
    status = useShowStatus();
  const assign = useTemplateAssignment(report);
  const [dropRange, setDropRange] = useState<TimeRange | null>(null);
  const ready = useReadyTracks().includes(track.id);
  const timingRevision = useOfflineTimingRevision(track.id);
  const timingQuery = useQuery({
    queryKey: ["track-timing", roomId, track.id, track.trackId, project.offlineStages, timingRevision, store.playerId],
    queryFn: ({ signal }) => store.trackTiming(roomId, track.id, signal),
    enabled: Boolean(roomId && timingRevision),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === roomId &&
      query.queryKey[2] === track.id &&
      query.queryKey[3] === track.trackId &&
      query.queryKey[6] === store.playerId &&
      JSON.stringify(query.queryKey[4]) === JSON.stringify(project.offlineStages)
        ? previous
        : undefined,
  });
  const timing = timingRevision ? timingQuery.data : null;
  const starts = useMemo(() => {
    if (!timing?.sectionsReady) return emptyStarts;
    if (!track.sectionStartsMs) return timing.detectedSectionStartsMs ?? timing.sectionStartsMs;
    const bars = new Set(timing.barStartsMs);
    return track.sectionStartsMs.filter((start) => bars.has(start));
  }, [timing, track.sectionStartsMs]);
  const view = {
    firstMs: scale.time(viewportLeft) - offset,
    lastMs: scale.time(viewportLeft + viewportWidth) - offset,
  };
  const dropAt = (clientX: number, lane: HTMLDivElement) =>
    sectionAt(starts, track.durationMs, scale.time(clientX - lane.getBoundingClientRect().left) - offset);
  const saveSections = (sectionStartsMs: number[]) => {
    const current = store.snapshot?.project;
    if (!current || current.roomId !== project.roomId || !current.tracks.some(({ id }) => id === track.id)) return;
    void store.save({
      ...current,
      tracks: current.tracks.map((item) => (item.id === track.id ? { ...item, sectionStartsMs } : item)),
    });
  };
  const reorder = (delta: number) => {
    const tracks = [...project.tracks];
    const moved = tracks.splice(index, 1)[0];
    tracks.splice(index + delta, 0, moved);
    void store.save({ ...project, tracks });
  };
  return (
    <div
      data-music-row={track.id}
      className="grid h-[var(--timeline-row-height)] border-b border-white/[0.07]"
      style={{
        gridTemplateColumns: "var(--sequencer-sidebar-width) 1fr",
        contentVisibility: "auto",
        containIntrinsicSize: "auto var(--timeline-row-height)",
      }}
    >
      <div
        data-music-label
        className="sticky left-0 z-10 flex min-w-0 items-center gap-2.5 border-r border-white/[0.07] bg-card px-3"
      >
        <div className="min-w-0 flex-1">
          <Button
            variant="ghost"
            className="block h-auto w-full truncate px-1 py-1 text-left text-xs font-medium text-foreground"
            title={track.title}
            onClick={() => {
              void store.control("seek", { positionMs: offset });
            }}
          >
            {track.title}
          </Button>
          <p className="truncate px-1 text-2xs text-foreground/55">
            {[track.artist, formatTime(track.durationMs / 1000)].filter(Boolean).join(" · ")}
            {!ready &&
              (project.playlistRevision != null && !track.audioObjectKey && !track.soundcloudUrl
                ? " · Add audio to play"
                : " · Audio unavailable or preparing")}
          </p>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-md bg-background/35 p-0.5">
          {project.playlistRevision == null && (
            <>
              <IconButton
                label={`Move ${track.title} earlier`}
                size="inline"
                variant="ghost"
                className={trackControl}
                disabled={index === 0 || status.disabled}
                onClick={() => reorder(-1)}
              >
                <ArrowUp className="size-3" />
              </IconButton>
              <IconButton
                label={`Move ${track.title} later`}
                size="inline"
                variant="ghost"
                className={trackControl}
                disabled={index === project.tracks.length - 1 || status.disabled}
                onClick={() => reorder(1)}
              >
                <ArrowDown className="size-3" />
              </IconButton>
            </>
          )}
          <IconButton
            label={`Assign template to ${track.title}`}
            size="inline"
            variant="ghost"
            className={trackControl}
            disabled={!project.templates.length || status.disabled || !roomId}
            onClick={() => editor.editClip({ clipId: null, occurrenceId: track.id })}
          >
            <Plus className="size-3" />
          </IconButton>
          {project.playlistRevision == null && (
            <IconButton
              label={`Remove ${track.title} occurrence`}
              size="inline"
              variant="destructive"
              className={trackControl}
              disabled={status.disabled}
              onClick={() => {
                const tracks = project.tracks.filter((item) => item.id !== track.id);
                void store.save({
                  ...project,
                  tracks,
                  clips: project.clips.filter((clip) => clip.occurrenceId !== track.id),
                });
              }}
            >
              <X className="size-3" />
            </IconButton>
          )}
        </div>
      </div>
      <div
        className="relative overflow-hidden bg-background"
        data-template-lane
        aria-label={`Template lane for ${track.title}`}
        onDragOver={(event) => {
          if (!isTemplateDrag(event.dataTransfer) || status.disabled || !roomId) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          const next = dropAt(event.clientX, event.currentTarget);
          setDropRange((previous) =>
            previous?.startMs === next.startMs && previous.endMs === next.endMs ? previous : next,
          );
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropRange(null);
        }}
        onDrop={(event) => {
          if (!isTemplateDrag(event.dataTransfer)) return;
          event.preventDefault();
          setDropRange(null);
          const id = draggedTemplate(event.dataTransfer);
          if (id && !status.disabled) {
            const range = dropAt(event.clientX, event.currentTarget);
            void assign(id, track.id, roomId, range.startMs, range.endMs);
          }
        }}
        onDoubleClick={(event) => {
          if (event.target === event.currentTarget && project.templates.length)
            editor.editClip({ clipId: null, occurrenceId: track.id });
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 border-x border-white/[0.04] bg-white/[0.018]"
          style={{ left: scale.x(offset), width: scale.x(track.durationMs) }}
        />
        {timing && view.lastMs >= 0 && view.firstMs <= track.durationMs && (
          <MusicGridLayer
            bars={timing.barStartsMs}
            beats={timing.beatStartsMs}
            spectrum={timing.spectrum}
            starts={starts}
            sectionsReady={timing.sectionsReady}
            offset={offset}
            durationMs={track.durationMs}
            scale={scale}
            view={view}
            disabled={status.disabled}
            onChange={saveSections}
          />
        )}
        {dropRange && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-1.5 z-20 rounded-md border border-primary/70 bg-primary/15"
            style={{ left: scale.x(offset + dropRange.startMs), width: scale.x(dropRange.endMs - dropRange.startMs) }}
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
