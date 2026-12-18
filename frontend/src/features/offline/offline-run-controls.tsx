import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { unwrap } from "@/api/client";
import { BackendContext } from "@/api/backend-context";
import type { BackendStore } from "@/api/store";
import { useBackendStatus } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { SelectElement } from "@/features/nodes/elements";
import type {
  OfflineFrameData,
  OfflinePortData,
  OfflineSegmentData,
  OfflineViewTiming,
} from "@/features/streams/offline-port-data";
import { OfflineTrackPlayback, type OfflineTrackSelection } from "./offline-track-playback";

export type OfflineViewSnapshot = {
  analysisId: string;
  revision: number;
  ports: OfflinePortData;
  frames: OfflineFrameData;
  segments: OfflineSegmentData;
  timing: OfflineViewTiming;
};

export function OfflineRunControls({
  online,
  onViews,
  onTrack,
}: {
  online: BackendStore;
  onViews: (preview?: OfflineViewSnapshot) => void;
  onTrack: (track?: OfflineTrackSelection) => void;
}) {
  const { connection, revision } = useBackendStatus();
  const tracks = useQuery({
    queryKey: ["offline-tracks"],
    queryFn: () => unwrap(online.http.GET("/api/v1/offline/tracks")),
  });
  const [selection, select] = useState("");
  const keyOf = ({ roomId, trackId }: { roomId: string; trackId: string }) => JSON.stringify([roomId, trackId]);
  const selected = tracks.data?.find((track) => keyOf(track) === selection);
  const run = useMutation({
    mutationFn: async ({ track, generation }: { track: NonNullable<typeof selected>; generation: number }) => ({
      values: await unwrap(
        online.http.POST("/api/v1/offline/run", { body: { roomId: track.roomId, trackId: track.trackId } }),
      ),
      key: keyOf(track),
      generation,
    }),
    onSuccess: ({ values, generation }) => {
      onViews({
        analysisId: values.analysisId,
        revision: generation,
        ports: values.views,
        frames: values.frames,
        segments: values.segments,
        timing: values.timing,
      });
    },
  });
  const current = run.data?.key === selection && run.data.generation === revision ? run.data.values.results : [];
  return (
    <section aria-label="Offline analysis" className="flex flex-wrap items-center gap-2 px-4 pb-2 text-xs">
      <div className="w-full min-w-0 sm:w-72">
        <SelectElement
          label="Track"
          value={selection}
          disabled={run.isPending || !tracks.data?.length}
          placeholder={tracks.isPending ? "Loading playlist tracks…" : "Choose a playlist track"}
          options={(tracks.data ?? []).map((track) => ({ value: keyOf(track), label: track.label }))}
          onValueChange={(value) => {
            select(value);
            onTrack(tracks.data?.find((track) => keyOf(track) === value));
            onViews();
            run.reset();
          }}
        />
      </div>
      <Button
        loading={run.isPending}
        disabled={connection !== "connected" || !selected}
        onClick={() => {
          if (selected) {
            onViews();
            run.mutate({ track: selected, generation: revision });
          }
        }}
      >
        Run analysis
      </Button>
      {selected && (
        <BackendContext value={online}>
          <OfflineTrackPlayback roomId={selected.roomId} trackId={selected.trackId} />
        </BackendContext>
      )}
      {tracks.isSuccess && !tracks.data.length && <span>Add music in the player to analyze a track.</span>}
      {(tracks.error || run.error) && (
        <span role="alert" className="text-destructive">
          {(tracks.error ?? run.error)?.message}
        </span>
      )}
      {current.map(({ name, shape, scalar, hopMs }) => (
        <span key={name}>
          {name} · {scalar ?? shape.join(" × ")}
          {hopMs ? ` · ${hopMs} ms hop` : ""}
        </span>
      ))}
    </section>
  );
}
