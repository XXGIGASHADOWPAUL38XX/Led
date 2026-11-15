import { useId, useState } from "react";
import type { ShowTrack } from "@/api/sequencer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function TemplateTargetDialog({
  tracks,
  room,
  disabled,
  busy,
  onAssign,
  onClose,
}: {
  tracks: readonly ShowTrack[];
  room: string;
  disabled: boolean;
  busy: boolean;
  onAssign: (occurrenceId: string, startMs: number) => Promise<boolean>;
  onClose: () => void;
}) {
  const [trackId, setTrack] = useState(tracks[0]?.id ?? "");
  const [start, setStart] = useState("0");
  const track = tracks.find((track) => track.id === trackId);
  const id = useId();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent aria-describedby={`${id}-help`} onInteractOutside={(event) => event.preventDefault()}>
        <DialogTitle className="mb-3 text-sm font-semibold">Assign template</DialogTitle>
        <p id={`${id}-help`} className="mb-3 text-xs text-muted-foreground">
          Choose music in {room}. Configure duration and LED bindings next.
        </p>
        <form
          className="space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await onAssign(trackId, Math.round(Number(start) * 1000))) onClose();
          }}
        >
          <label id={`${id}-music`} className="text-xs">
            Music
          </label>
          <Select
            value={trackId}
            onValueChange={(value) => {
              setTrack(value);
              setStart("0");
            }}
            disabled={disabled}
          >
            <SelectTrigger aria-labelledby={`${id}-music`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {tracks.map((track, index) => (
                <SelectItem key={track.id} value={track.id}>
                  {index + 1}. {track.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="block space-y-1 text-xs">
            Start (seconds)
            <Input
              type="number"
              min={0}
              max={Math.max(0, (track?.durationMs ?? 1) - 1) / 1000}
              step=".001"
              required
              value={start}
              disabled={disabled}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={disabled || !track}>
              Continue
            </Button>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
