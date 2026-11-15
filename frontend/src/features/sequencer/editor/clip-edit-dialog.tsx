import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ShowFixture, ShowProject, ShowRoom, ShowTemplate, TemplateClip } from "@/api/sequencer";
import { clipError } from "../models/schedule";
import { useSequencer, useSequencerEditor, useShowProject, useShowStatus } from "../sequencer-context";

function ClipForm({
  project,
  room,
  occurrenceId,
  clip,
  template,
  sourceRoomId,
  startMs = 0,
  endMs,
}: {
  project: ShowProject;
  room: ShowRoom;
  occurrenceId: string;
  clip: TemplateClip | undefined;
  template?: ShowTemplate;
  sourceRoomId?: string | null;
  startMs?: number;
  endMs?: number;
}) {
  const store = useSequencer(),
    editor = useSequencerEditor(),
    status = useShowStatus();
  const track = project.tracks.find((track) => track.id === occurrenceId)!;
  const templates = template
    ? [...project.templates.filter((asset) => asset.id !== template.id), template]
    : project.templates;
  const [assetId, setAsset] = useState(clip?.templateId ?? template?.id ?? project.templates[0]?.id ?? "");
  const [start, setStart] = useState(String((clip?.startMs ?? startMs) / 1000)),
    [end, setEnd] = useState(String((clip?.endMs ?? endMs ?? track.durationMs) / 1000));
  const [bindings, setBindings] = useState<Record<string, string | null>>(() => {
      if (clip) return clip.bindings;
      const result: Record<string, string> = {};
      const source = template ?? project.templates[0];
      for (const [output, count] of Object.entries(source?.outputs ?? {})) {
        const fixture = room.fixtures.find(
          (fixture) => fixture.numberPoints === count && !Object.values(result).includes(fixture.id),
        );
        if (fixture) result[output] = fixture.id;
      }
      return result;
    }),
    [error, setError] = useState("");
  const bindingId = useId();
  const needsRemap = !!sourceRoomId && sourceRoomId !== room.id;
  const [remapped, setRemapped] = useState(false);
  const asset = templates.find((asset) => asset.id === assetId);
  return (
    <form
      aria-label="Template clip"
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!asset || (needsRemap && !remapped)) return;
        const fixtures: ShowFixture[] = [...room.fixtures];
        const mapped: Record<string, string> = {};
        for (const [output, count] of Object.entries(asset.outputs)) {
          let id = bindings[output];
          if (!id) {
            id = crypto.randomUUID();
            fixtures.push({
              id,
              name: output,
              numberPoints: count,
              position: [0, 1.6 + fixtures.length * 0.6, -5],
              angle: 0,
            });
          }
          mapped[output] = id;
        }
        const next: TemplateClip = {
          id: clip?.id ?? crypto.randomUUID(),
          roomId: room.id,
          occurrenceId,
          templateId: asset.id,
          startMs: Math.round(Number(start) * 1000),
          endMs: Math.round(Number(end) * 1000),
          bindings: mapped,
        };
        const problem = clipError(project, next);
        if (problem) {
          setError(problem);
          return;
        }
        if (new Set(Object.values(mapped)).size !== Object.keys(mapped).length) {
          setError("Use a distinct fixture for each output.");
          return;
        }
        const updated = {
          ...project,
          templates: project.templates.some((item) => item.id === asset.id)
            ? project.templates
            : [...project.templates, asset],
          rooms: project.rooms.map((item) => (item.id === room.id ? { ...room, fixtures } : item)),
          clips: [...project.clips.filter((item) => item.id !== next.id), next],
        };
        if (await store.save(updated)) {
          editor.selectClip(next.id);
          editor.editClip(null);
        }
      }}
    >
      <p className="text-xs text-muted-foreground">
        {track.title} · {room.name}
      </p>
      <div className="space-y-1">
        <label className="text-xs" id="clip-template-label">
          Template
        </label>
        <Select
          value={assetId}
          onValueChange={(id) => {
            setAsset(id);
            setBindings({});
          }}
        >
          <SelectTrigger aria-labelledby="clip-template-label" className="w-full rounded border border-border p-2">
            <SelectValue placeholder="Import a template first" />
          </SelectTrigger>
          <SelectContent>
            {templates.map((asset) => (
              <SelectItem key={asset.id} value={asset.id}>
                {asset.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-xs">
          Start (seconds)
          <Input
            autoFocus
            type="number"
            min={0}
            max={track.durationMs / 1000}
            step=".001"
            required
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          End (seconds)
          <Input
            type="number"
            min=".001"
            max={track.durationMs / 1000}
            step=".001"
            required
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </label>
      </div>
      {needsRemap && (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={remapped} onChange={(event) => setRemapped(event.target.checked)} />
          Remap this template from room {sourceRoomId} to {room.name} using the fixture bindings below.
        </label>
      )}
      {asset && (
        <fieldset className="space-y-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs">Room fixture mapping</legend>
          {Object.entries(asset.outputs).map(([output, count], index) => (
            <div key={output} className="space-y-1 text-xs">
              <p id={`${bindingId}-${index}`}>
                {output} · {count} LEDs
              </p>
              <Select
                value={bindings[output] ? `fixture:${bindings[output]}` : "new"}
                onValueChange={(value) =>
                  setBindings({ ...bindings, [output]: value === "new" ? null : value.slice(8) })
                }
              >
                <SelectTrigger
                  aria-labelledby={`${bindingId}-${index}`}
                  className="w-full rounded border border-border p-2"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="new">Create a room fixture</SelectItem>
                  {room.fixtures
                    .filter((fixture) => fixture.numberPoints === count)
                    .map((fixture) => (
                      <SelectItem key={fixture.id} value={`fixture:${fixture.id}`}>
                        {fixture.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={!asset || status.disabled || (needsRemap && !remapped)} loading={status.busy}>
          Save clip
        </Button>
        <Button variant="ghost" onClick={() => editor.editClip(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function ClipEditDialog() {
  const project = useShowProject(),
    editor = useSequencerEditor();
  const target = editor.editing;
  const room = project?.rooms.find((room) => room.id === (target?.roomId ?? editor.roomId)) ?? project?.rooms[0];
  if (!project || !room || !target || !project.tracks.some((track) => track.id === target.occurrenceId)) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) editor.editClip(null);
      }}
    >
      <DialogContent
        aria-describedby="clip-help"
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[90vh] w-[min(92vw,520px)] overflow-auto"
      >
        <DialogTitle className="mb-2 text-sm font-semibold">
          {target.clipId ? "Edit template clip" : "Assign template"}
        </DialogTitle>
        <p id="clip-help" className="mb-4 text-xs text-muted-foreground">
          Times are relative to the beginning of this music. Unassigned intervals stay dark.
        </p>
        <ClipForm
          key={target.clipId ?? `${room.id}:${target.occurrenceId}`}
          project={project}
          room={room}
          occurrenceId={target.occurrenceId}
          template={target.template}
          sourceRoomId={target.sourceRoomId}
          startMs={target.startMs}
          endMs={target.endMs}
          clip={project.clips.find((clip) => clip.id === target.clipId)}
        />
      </DialogContent>
    </Dialog>
  );
}
