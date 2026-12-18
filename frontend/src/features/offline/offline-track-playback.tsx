import { Pause, Play } from "lucide-react";
import type { SequencerStore, ShowProject } from "@/api/sequencer";
import { IconButton } from "@/components/ui/icon-button";
import { trackOffsets } from "@/features/sequencer/models/schedule";
import { ShowSeekControl, type SeekRange } from "@/features/sequencer/playback/show-seek-control";
import {
  useRoomPlayback,
  useShowProject,
  useShowStatus,
  useShowTransport,
} from "@/features/sequencer/sequencer-context";
import type { TrackClock } from "@/features/streams/offline-port-data";

export type OfflineTrackSelection = { roomId: string; trackId: string };

function seekRange(project: ShowProject | null, trackId: string): SeekRange | undefined {
  const match = trackOffsets(project?.tracks ?? []).find(({ track }) => track.id === trackId);
  return match && { startMs: match.offset, durationMs: match.track.durationMs };
}

export function offlineTrackClock(store: SequencerStore, { roomId, trackId }: OfflineTrackSelection): TrackClock {
  let project: ShowProject | null = null;
  let range: SeekRange | undefined;
  return {
    subscribe(listener) {
      const stopTransport = store.subscribe("transport", listener);
      const stopProject = store.subscribe("project", listener);
      return () => {
        stopTransport();
        stopProject();
      };
    },
    position() {
      const transport = store.transport;
      if (store.roomId !== roomId || !transport) return null;
      const current = store.snapshot?.project ?? null;
      if (current !== project) {
        project = current;
        range = seekRange(project, trackId);
      }
      if (!range) return null;
      const local = transport.positionMs - range.startMs;
      const atEnd = !transport.occurrenceId && local === range.durationMs;
      return transport.occurrenceId === trackId || atEnd ? local : null;
    },
  };
}

export function OfflineTrackPlayback({ roomId, trackId }: OfflineTrackSelection) {
  const store = useRoomPlayback(roomId);
  const project = useShowProject();
  const status = useShowStatus();
  const transport = useShowTransport();
  const range = store.roomId === roomId ? seekRange(project, trackId) : undefined;
  const active = transport?.occurrenceId === trackId;
  const playing = active && transport?.playing;
  const analysis = transport?.offlineTracks?.[trackId];
  const playBlocked = Boolean(transport?.offlineError || (analysis && analysis.state !== "ready"));

  async function toggle() {
    if (!range) return;
    if (playing) {
      await store.control("pause");
      return;
    }
    if (!active && !(await store.control("seek", { positionMs: range.startMs }))) return;
    if (!store.transport?.playing) await store.control("play");
  }

  if (!range) return null;
  return (
    <section aria-label="Track playback" className="flex min-w-64 flex-1 items-center gap-2">
      <IconButton
        label={playing ? "Pause selected track" : "Play selected track"}
        disabled={status.disabled || (!playing && playBlocked)}
        onClick={() => void toggle()}
      >
        {playing ? <Pause /> : <Play />}
      </IconButton>
      <ShowSeekControl key={trackId} range={range} />
      {(status.error || transport?.error) && (
        <span role="alert" className="text-destructive">
          {status.error || transport?.error}
        </span>
      )}
    </section>
  );
}
