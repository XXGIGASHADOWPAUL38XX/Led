import { useId, useState } from "react";
import { Music2 } from "lucide-react";
import type { components } from "@/api/schema";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatTime } from "@/features/player/format-time";
import { useSequencer, useShowStatus } from "@/features/sequencer/sequencer-context";

type Preview = components["schemas"]["SoundCloudPreview"];
type Kind = components["schemas"]["SoundCloudLink"]["kind"];
function TrackArtwork({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded bg-primary/10 text-primary">
      {url && !failed ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Music2 aria-hidden="true" className="size-4" />
      )}
    </span>
  );
}

export function SoundCloudImportDialog({
  playlist,
  onClose,
  onImported,
}: {
  playlist: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const id = useId();
  const store = useSequencer();
  const status = useShowStatus();
  const [kind, setKind] = useState<Kind>("playlist");
  const [url, setUrl] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const busy = waiting || status.busy;
  const TrackRow = kind === "playlist" ? "label" : "div";

  async function loadPreview() {
    setWaiting(true);
    setError("");
    setPreview(null);
    try {
      const result = await store.previewSoundCloud(url.trim(), kind);
      setPreview(result);
      setSelected(result.tracks.map(({ soundcloud_id }) => soundcloud_id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not preview the SoundCloud link.");
    } finally {
      setWaiting(false);
    }
  }

  async function addTracks() {
    if (preview && (await store.importSoundCloud(preview.id, selected))) onImported();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="grid max-h-[90vh] w-[min(92vw,32rem)] gap-3 overflow-auto">
        <DialogTitle>Add tracks</DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">Import into {playlist}.</DialogDescription>
        <div
          className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-1"
          aria-label="SoundCloud source"
        >
          {(["playlist", "track"] as const).map((value) => (
            <Button
              key={value}
              variant={value === kind ? "default" : "ghost"}
              aria-pressed={value === kind}
              disabled={busy}
              onClick={() => {
                setKind(value);
                setUrl("");
                setPreview(null);
                setError("");
              }}
            >
              SoundCloud {value}
            </Button>
          ))}
        </div>
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void loadPreview();
          }}
        >
          <label htmlFor={id} className="text-xs">
            SoundCloud {kind} URL
          </label>
          <div className="flex gap-2">
            <Input
              id={id}
              type="url"
              required
              disabled={busy}
              value={url}
              placeholder="https://soundcloud.com/…"
              onChange={(event) => {
                setUrl(event.target.value);
                setPreview(null);
                setError("");
              }}
            />
            <Button type="submit" variant="outline" loading={waiting} disabled={busy || !url.trim()}>
              Preview
            </Button>
          </div>
        </form>
        {preview && (
          <>
            <section aria-label="SoundCloud results" className="rounded-md border border-border bg-background/40 p-2">
              {kind === "playlist" && (
                <div className="flex items-center justify-between gap-2 border-b border-border p-1 text-xs">
                  <strong className="truncate">{preview.name}</strong>
                  <span className="shrink-0 text-muted-foreground">{selected.length} selected</span>
                </div>
              )}
              {preview.tracks.length === 100 && (
                <p className="px-1 py-1 text-2xs text-muted-foreground">Showing the first 100 tracks.</p>
              )}
              <div className="max-h-52 divide-y divide-border overflow-auto">
                {preview.tracks.map((track) => (
                  <TrackRow key={track.soundcloud_id} className="flex items-center gap-2.5 px-1 py-1.5 text-xs">
                    {kind === "playlist" && (
                      <input
                        type="checkbox"
                        className="accent-primary"
                        disabled={busy}
                        checked={selected.includes(track.soundcloud_id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelected((value) =>
                            checked
                              ? [...value, track.soundcloud_id]
                              : value.filter((item) => item !== track.soundcloud_id),
                          );
                        }}
                      />
                    )}
                    <TrackArtwork key={track.artwork_url} url={track.artwork_url} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{track.title}</span>
                      {(track.artist || Boolean(track.genres?.length)) && (
                        <span className="block truncate text-muted-foreground">
                          {[track.artist, ...(track.genres ?? [])].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {formatTime(track.duration_ms / 1000)}
                    </span>
                  </TrackRow>
                ))}
              </div>
            </section>
            <p className="text-xs text-muted-foreground">
              Led downloads and analyzes the added tracks in the background.
            </p>
          </>
        )}
        {(error || status.error) && (
          <p role="alert" className="text-destructive text-xs">
            {error || status.error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={status.busy}
            disabled={busy || !selected.length || !preview}
            onClick={() => void addTracks()}
          >
            Add {selected.length || ""} {selected.length === 1 ? "track" : "tracks"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
