import { useNavigate } from "react-router";
import { nodeTemplateUrl } from "@/api/node-document";
import { createPortal } from "react-dom";
import type { ShowProject, TemplateClip } from "@/api/sequencer";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TimelineScale } from "../models/timeline-scale";
import { clipTime } from "../models/clip-placement";
import { useSequencer, useSequencerEditor, useShowStatus } from "../sequencer-context";
import { useClipInteraction } from "./use-clip-interaction";

export function TemplateClipItem({
  project,
  clip,
  offset,
  scale,
  report,
}: {
  project: ShowProject;
  clip: TemplateClip;
  offset: number;
  scale: TimelineScale;
  report: (error: string) => void;
}) {
  const store = useSequencer(),
    editor = useSequencerEditor(),
    status = useShowStatus();
  const interaction = useClipInteraction(
    project,
    clip,
    scale,
    async (value) => {
      const current = store.snapshot!.project;
      if (await store.save({ ...current, clips: [...current.clips.filter((item) => item.id !== value.id), value] }))
        editor.selectClip(value.id);
    },
    report,
  );
  const preview = interaction.draft;
  const displayed = preview && preview.mode !== "move" ? preview.clip : clip;
  const template = project.templates.find((asset) => asset.id === clip.templateId)!;
  const track = project.tracks.find((track) => track.id === clip.occurrenceId)!;
  const navigate = useNavigate();
  const open = () =>
    navigate(nodeTemplateUrl(template.name), {
      state: { nodeTemplate: { kind: "version", id: template.id, roomId: clip.roomId } },
    });
  const edit = () => editor.editClip({ clipId: clip.id, occurrenceId: clip.occurrenceId });
  const times = (value: TemplateClip) => `${clipTime(value.startMs)} – ${clipTime(value.endMs)}`;
  return (
    <>
      <div
        data-template-clip={clip.id}
        onFocusCapture={() => editor.selectClip(clip.id)}
        className={cn(
          "absolute top-3 h-12 rounded-md border bg-primary/15 shadow-sm focus-within:ring-2 focus-within:ring-ring",
          editor.clipId === clip.id ? "border-primary" : "border-primary/30",
          preview?.mode === "move" && !preview.duplicate && "opacity-30",
        )}
        style={{
          left: scale.x(offset + displayed.startMs),
          width: Math.max(8, scale.x(displayed.endMs - displayed.startMs)),
        }}
      >
        <Button
          {...interaction.handlers("move")}
          variant="ghost"
          disabled={status.disabled}
          data-clip-body
          aria-label={`${template.name} on ${track.title}`}
          aria-pressed={editor.clipId === clip.id}
          onFocus={() => editor.selectClip(clip.id)}
          onClick={() => editor.selectClip(clip.id)}
          onDoubleClick={open}
          onContextMenu={(event) => {
            event.preventDefault();
            edit();
          }}
          className={cn(
            "h-full w-full cursor-grab touch-none flex-col items-start justify-center overflow-hidden text-left active:cursor-grabbing",
            scale.x(displayed.endMs - displayed.startMs) < 28 ? "px-0" : "px-3",
          )}
          onKeyUp={(event) => {
            if (event.key === "Enter") {
              if (event.shiftKey) edit();
              else open();
            }
          }}
          title={`${template.name} · ${times(displayed)} · Double-click to open nodes · Shift+Enter to edit timing`}
        >
          <span className="block max-w-full truncate">{template.name}</span>
          <span className="block max-w-full truncate font-mono text-[9px] text-muted-foreground">
            {times(displayed)}
          </span>
        </Button>
        <Button
          {...interaction.handlers("start")}
          style={{ display: scale.x(displayed.endMs - displayed.startMs) >= 28 ? undefined : "none" }}
          variant="ghost"
          disabled={status.disabled}
          aria-label={`Resize start of ${template.name}`}
          className="absolute inset-y-0 left-0 w-2 cursor-ew-resize touch-none rounded-r-none p-0 hover:bg-primary/40"
        />
        <Button
          {...interaction.handlers("end")}
          style={{ display: scale.x(displayed.endMs - displayed.startMs) >= 28 ? undefined : "none" }}
          variant="ghost"
          disabled={status.disabled}
          aria-label={`Resize end of ${template.name}`}
          className="absolute inset-y-0 right-0 w-2 cursor-ew-resize touch-none rounded-l-none p-0 hover:bg-primary/40"
        />
      </div>
      {preview?.mode === "move" &&
        createPortal(
          <div
            data-clip-preview
            className={cn(
              "pointer-events-none absolute top-3 z-40 h-12 rounded-md border border-primary bg-card/95 px-2 py-1 shadow-lg",
              !preview.valid && "border-destructive text-destructive",
            )}
            style={{
              left: scale.x(preview.offset + preview.clip.startMs),
              width: Math.max(8, scale.x(preview.clip.endMs - preview.clip.startMs)),
            }}
          >
            <span className="block truncate text-xs">
              {preview.duplicate ? "Copy · " : ""}
              {template.name}
            </span>
          </div>,
          preview.lane,
        )}
      {preview &&
        createPortal(
          <output
            aria-label="Clip placement"
            className="pointer-events-none fixed z-50 rounded border border-border bg-card px-2 py-1 font-mono text-2xs whitespace-nowrap shadow-lg"
            style={{
              left: Math.max(
                8,
                Math.min(
                  window.innerWidth - 300,
                  preview.lane.getBoundingClientRect().left + scale.x(preview.offset + preview.clip.startMs),
                ),
              ),
              top: Math.max(8, preview.lane.getBoundingClientRect().top - 28),
            }}
          >
            {preview.duplicate ? "Copy · " : ""}
            {project.tracks.find((track) => track.id === preview.clip.occurrenceId)?.title} · {times(preview.clip)}
          </output>,
          document.body,
        )}
    </>
  );
}
