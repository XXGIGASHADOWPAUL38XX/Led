import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { PlaylistAnalysisProgress } from "@/api/sequencer";
import { useOfflineExports } from "@/features/offline/use-offline-exports";
import {
  usePlaylistAnalysis,
  useSequencer,
  useShowProject,
  useShowStatus,
  useShowTransport,
} from "@/features/sequencer/sequencer-context";

type TrackProgress = PlaylistAnalysisProgress["tracks"][string];
const labels = {
  error: "Failed",
  queued: "Queued",
  ready: "Complete",
  running: "Running",
};

function TrackAnalysisProgress({ steps, progress }: { steps: readonly string[]; progress: TrackProgress }) {
  const segments = steps.map((label, index) => {
    const state: TrackProgress["state"] =
      index < progress.step || progress.state === "ready"
        ? "ready"
        : index === progress.step
          ? progress.state
          : "queued";
    return { label, state, percent: state === "ready" ? 100 : state === "running" ? progress.percent : 0 };
  });
  const completed = segments.filter(({ state }) => state === "ready").length;
  return (
    <div className="space-y-3">
      <div
        role="progressbar"
        aria-label="Song analysis"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={completed}
        aria-valuetext={`${completed} of ${steps.length} steps complete`}
        className="flex gap-1"
      >
        {segments.map(({ state, percent }, index) => (
          <span key={index} className="relative h-2 flex-1 overflow-hidden rounded-sm bg-blue-500/15">
            {percent === null ? (
              <span className="absolute inset-0 bg-blue-400/75 motion-safe:animate-pulse" />
            ) : (
              <span className="block h-full bg-blue-500" style={{ width: `${percent}%` }} />
            )}
            {state === "error" && <span className="bg-destructive/50 absolute inset-0" />}
          </span>
        ))}
      </div>
      <ol className="space-y-1.5">
        {segments.map(({ label, state, percent }, index) => (
          <li key={index} className="flex items-start justify-between gap-3 text-xs">
            <span>{label}</span>
            <span className={state === "error" ? "text-destructive" : "text-muted-foreground"}>
              {state === "running" && percent !== null ? `${percent}%` : labels[state]}
            </span>
          </li>
        ))}
      </ol>
      {progress.error && <p className="text-destructive text-xs">{progress.error}</p>}
    </div>
  );
}

export function PlaylistAnalysisDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const job = usePlaylistAnalysis();
  const transport = useShowTransport();
  const project = useShowProject();
  const { disabled, error } = useShowStatus();
  const store = useSequencer();
  const { data: exports } = useOfflineExports();
  if (!open) return null;
  const loading = transport?.playlistLoading ?? false;
  const analysis = loading ? null : job;
  const entries = Object.entries(analysis?.tracks ?? {});
  const ready = entries.filter(([, progress]) => progress.state === "ready").length;
  const failed = entries.filter(([, progress]) => progress.state === "error");
  const running = loading || entries.length > ready + failed.length;
  const current =
    entries.find(([, progress]) => progress.state === "running") ??
    entries.find(([, progress]) => progress.state === "queued") ??
    failed[0] ??
    entries.at(-1);
  const title = project?.tracks.find(({ id }) => id === current?.[0])?.title;
  const loadError =
    transport?.error ||
    error ||
    (!analysis && !loading ? "No tracks were queued. Check the playlist URL and try again." : "");
  const pendingStages =
    project?.offlineStages?.map(
      ({ templateId }, index) =>
        exports?.find(({ id }) => id === templateId)?.metadata.name ?? `Offline stage ${index + 1}`,
    ) ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby="playlist-analysis-summary"
        className="flex max-h-[85dvh] w-[min(92vw,540px)] flex-col gap-3"
      >
        <DialogTitle>Playlist analysis</DialogTitle>
        <p id="playlist-analysis-summary" className="text-sm text-muted-foreground">
          {analysis
            ? `${ready} of ${entries.length} tracks ready${failed.length ? ` · ${failed.length} failed` : ""}`
            : loadError
              ? "Playlist could not be loaded."
              : "Loading playlist…"}
        </p>
        {current && analysis && (
          <section aria-label="Current song" className="space-y-3 rounded-lg border border-border bg-background/35 p-3">
            <h3 className="text-sm font-medium">{title}</h3>
            <TrackAnalysisProgress steps={["Downloading audio", ...analysis.stages]} progress={current[1]} />
          </section>
        )}
        {!analysis && loading && !loadError && (
          <TrackAnalysisProgress
            steps={["Loading playlist", ...pendingStages]}
            progress={{ step: 0, state: "running", percent: null, error: "" }}
          />
        )}
        {loadError && (
          <p role="alert" className="text-destructive text-sm">
            {loadError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          {failed.length > 0 && !running && (
            <Button variant="outline" disabled={disabled} onClick={() => void store.preparePlaylist()}>
              Retry failed tracks
            </Button>
          )}
          <Button onClick={() => onOpenChange(false)}>{running ? "Run in background" : "Close"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
