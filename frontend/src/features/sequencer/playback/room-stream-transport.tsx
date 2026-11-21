import { useMemo } from "react";
import { Link } from "react-router";
import { SelectElement } from "@/features/nodes/elements";
import { useRoomPlayback, useShowProject, useShowStatus, useShowTransport } from "../sequencer-context";
import { trackOffsets } from "../models/schedule";
import { TransportBar } from "./transport-bar";

export function RoomStreamTransport({ roomId }: { roomId: string }) {
  const store = useRoomPlayback(roomId);
  const project = useShowProject();
  const status = useShowStatus();
  const transport = useShowTransport();
  const tracks = useMemo(
    () =>
      trackOffsets(project?.tracks ?? []).map(({ track, offset }) => ({
        value: track.id,
        label: track.artist ? `${track.title} · ${track.artist}` : track.title,
        positionMs: offset,
      })),
    [project],
  );
  const active = store.roomId === roomId && project !== null;
  return (
    <section aria-label="Room playback" className="rounded-lg border border-border bg-card px-3 py-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-xs font-medium">Room playback</h3>
        {active && tracks.length > 0 && (
          <div className="w-full min-w-0 sm:w-64">
            <SelectElement
              label="Music"
              value={transport?.occurrenceId ?? ""}
              options={tracks}
              disabled={status.disabled}
              onValueChange={(value) => {
                const track = tracks.find((track) => track.value === value);
                if (track) void store.control("seek", { positionMs: track.positionMs });
              }}
            />
          </div>
        )}
        {active && <TransportBar compact />}
        <Link
          className="text-xs text-violet-300 hover:underline sm:ml-auto"
          to={`/player#${encodeURIComponent(roomId)}`}
        >
          Open player
        </Link>
      </div>
      {active && tracks.length === 0 && (
        <p className="text-xs text-muted-foreground">Add music in the room’s player.</p>
      )}
      {!active && !status.error && (
        <p role="status" className="text-xs text-muted-foreground">
          Loading room playlist…
        </p>
      )}
      {status.error && (
        <p role="alert" className="text-destructive text-xs">
          {status.error}
        </p>
      )}
    </section>
  );
}
