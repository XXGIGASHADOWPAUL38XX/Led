import { useMemo } from "react";
import { Link, useLocation } from "react-router";
import { playerContext } from "@/api/node-document";
import { SelectElement } from "@/features/nodes/elements";
import { useRoomPlayback, useShowProject, useShowStatus, useShowTransport } from "../sequencer-context";
import { trackOffsets } from "../models/schedule";
import { TransportBar } from "./transport-bar";

export function RoomStreamTransport({ roomId }: { roomId: string }) {
  const { search } = useLocation();
  const playerId = playerContext(search).playerId ?? null;
  const store = useRoomPlayback(roomId, playerId);
  const project = useShowProject();
  const status = useShowStatus();
  const transport = useShowTransport();
  const tracks = useMemo(
    () =>
      trackOffsets(project?.tracks ?? []).map(({ track, offset }) => ({
        value: track.id,
        label: track.artist ? `${track.title} · ${track.artist}` : track.title,
        startMs: offset,
        durationMs: track.durationMs,
      })),
    [project],
  );
  const active = store.roomId === roomId && store.playerId === playerId && project !== null;
  const selected =
    tracks.find((track) => track.value === transport?.occurrenceId) ??
    (transport && transport.positionMs >= transport.durationMs ? tracks.at(-1) : tracks[0]);
  return (
    <section aria-label="Room playback" className="w-full min-w-0 lg:w-auto lg:min-w-[28rem] lg:flex-1">
      <div className="flex flex-wrap items-center gap-2">
        {active && tracks.length > 0 && (
          <div className="w-full min-w-0 sm:w-64">
            <SelectElement
              label="Music"
              value={selected?.value ?? ""}
              options={tracks}
              disabled={status.disabled}
              onValueChange={(value) => {
                const track = tracks.find((track) => track.value === value);
                if (track) void store.control("seek", { positionMs: track.startMs });
              }}
            />
          </div>
        )}
        {active && selected && <TransportBar compact seekRange={selected} />}
        <Link
          className="shrink-0 rounded text-xs text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          to={`/player${search}#${encodeURIComponent(roomId)}`}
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
