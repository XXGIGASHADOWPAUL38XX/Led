import { useCallback, useState, useSyncExternalStore, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, GripVertical, Music2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatTime } from "@/features/player/format-time";
import { PlaylistAnalysisDialog } from "@/features/player/offline-pipeline/playlist-analysis-dialog";
import { useSequencer, useShowProject, useShowStatus } from "@/features/sequencer/sequencer-context";
import { AddTrackForm } from "./add-track-form";
import { SoundCloudImportDialog } from "./soundcloud-import-dialog";

const queryKey = ["playlists"] as const;
const dragType = "application/x-led-playlist-track";
const tileColors = [
  "bg-violet-500/15 text-violet-200",
  "bg-sky-500/15 text-sky-200",
  "bg-rose-500/15 text-rose-200",
  "bg-teal-500/15 text-teal-200",
  "bg-amber-500/15 text-amber-200",
];

type Action =
  { kind: "create" | "rename" | "delete" } | { kind: "track-remove"; id: string; title: string } | { kind: "upload" };

function destination(event: DragEvent) {
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientY >= box.top + box.height / 2;
}

export function PlaylistPanel() {
  const store = useSequencer();
  const project = useShowProject();
  const status = useShowStatus();
  const client = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [name, setName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const subscribe = useCallback((listener: () => void) => store.subscribe("transport", listener), [store]);
  const activeTrack = useSyncExternalStore(subscribe, () => store.transport?.occurrenceId);
  const playlists = useQuery({ queryKey, queryFn: () => store.listPlaylists() });
  const playlistId = project?.sources.find((source) => source.id === project.playerInstanceId)?.playlistId;
  const hasPlaylists = Boolean(playlists.data?.length);
  const active = playlists.data?.some(({ id }) => id === playlistId) ? playlistId : null;
  const tracks = active ? (project?.tracks ?? []) : [];
  const duration = tracks.reduce((total, track) => total + track.durationMs, 0);
  const updateList = () => client.invalidateQueries({ queryKey });
  const busy = status.disabled;

  async function load(playlistId: string) {
    if (playlistId === active) return;
    if (await store.selectPlaylist({ action: "load", playlistId })) {
      void updateList();
      setAnalysisOpen(
        Boolean(
          store.playlistAnalysis?.id &&
          store.snapshot?.project.tracks.some(({ audioObjectKey, soundcloudUrl }) => audioObjectKey || soundcloudUrl),
        ),
      );
    }
  }

  async function submitAction() {
    if (!action) return;
    if (action.kind === "track-remove") {
      if (await store.orderPlaylist(tracks.filter(({ id }) => id !== action.id).map(({ id }) => id))) setAction(null);
      return;
    }
    const saved =
      action.kind === "delete"
        ? project?.playlistRevision != null && (await store.removePlaylist(project.playlistRevision))
        : await store.selectPlaylist({ action: action.kind === "rename" ? "rename" : "create", name: name.trim() });
    if (saved) {
      setAction(null);
      void updateList();
    }
  }

  function dropTrack(event: DragEvent, target: string) {
    event.preventDefault();
    const id = event.dataTransfer.getData(dragType);
    const after = destination(event);
    setDrag(null);
    setDrop(null);
    if (!id || id !== drag || id === target || !tracks.some((track) => track.id === id)) return;
    const ids = tracks.map((track) => track.id).filter((item) => item !== id);
    const index = ids.indexOf(target);
    if (index < 0) return;
    ids.splice(index + Number(after), 0, id);
    if (ids.some((item, index) => item !== tracks[index].id)) void store.orderPlaylist(ids);
  }

  const upload = action?.kind === "upload";
  const destructive = action?.kind === "delete" || action?.kind === "track-remove";
  return (
    <aside
      aria-label="Playlists"
      className="flex min-h-0 min-w-0 flex-col overflow-hidden border-l border-border bg-background/80"
    >
      <div className="space-y-2 border-b border-border px-3 py-2.5">
        <h2 className="text-sm font-semibold">Playlists</h2>
        {hasPlaylists ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <Select value={active ?? ""} onValueChange={(id) => void load(id)} disabled={busy}>
              <SelectTrigger
                aria-label="Led playlist"
                className="h-8 min-w-0 flex-1 justify-between rounded-md border border-border bg-card px-2"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Music2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    <SelectValue placeholder="Select a playlist" />
                  </span>
                </span>
              </SelectTrigger>
              <SelectContent>
                {playlists.data?.map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <IconButton
              label="New playlist"
              variant="outline"
              className="size-8 shrink-0"
              disabled={busy}
              onClick={() => {
                setName("");
                setAction({ kind: "create" });
              }}
            >
              <Plus />
            </IconButton>
            {active && (
              <Menu>
                <MenuTrigger asChild>
                  <IconButton label="Playlist actions" variant="outline" className="size-8 shrink-0" disabled={busy}>
                    <Ellipsis />
                  </IconButton>
                </MenuTrigger>
                <MenuContent>
                  <MenuItem
                    onSelect={() => {
                      setName(project?.playlistName ?? "");
                      setAction({ kind: "rename" });
                    }}
                  >
                    Rename playlist
                  </MenuItem>
                  <MenuItem onSelect={() => setAction({ kind: "upload" })}>Upload an audio file…</MenuItem>
                  <MenuItem className="text-rose-300" onSelect={() => setAction({ kind: "delete" })}>
                    Delete playlist…
                  </MenuItem>
                </MenuContent>
              </Menu>
            )}
          </div>
        ) : playlists.isPending ? (
          <p role="status" className="text-xs text-muted-foreground">
            Loading playlists…
          </p>
        ) : !playlists.error ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">No playlists yet.</span>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setName("");
                setAction({ kind: "create" });
              }}
            >
              <Plus /> New playlist
            </Button>
          </div>
        ) : null}
      </div>
      {active && (
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-xs text-muted-foreground">
            {tracks.length} {tracks.length === 1 ? "track" : "tracks"} · {formatTime(duration / 1000)}
          </span>
          <Button size="sm" disabled={busy} onClick={() => setImportOpen(true)}>
            <Plus /> Add tracks
          </Button>
        </div>
      )}
      {playlists.error && (
        <p role="alert" className="text-destructive px-3 py-2 text-xs">
          {playlists.error.message}
        </p>
      )}
      <ol className="min-h-0 flex-1 space-y-0.5 overflow-x-hidden overflow-y-auto px-2 pb-2">
        {tracks.map((track, index) => (
          <li
            key={track.id}
            className={cn(
              "relative grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] items-center gap-1.5 rounded-md border border-transparent px-1.5 py-1",
              activeTrack === track.id ? "border-primary/20 bg-primary/10" : "hover:bg-card",
              drag === track.id && "opacity-50",
            )}
            onDragOver={(event) => {
              if (!drag || busy || drag === track.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const after = destination(event);
              if (drop?.id !== track.id || drop.after !== after) setDrop({ id: track.id, after });
            }}
            onDragLeave={(event) => {
              if (drop?.id === track.id && !event.currentTarget.contains(event.relatedTarget as Node | null))
                setDrop(null);
            }}
            onDrop={(event) => {
              if (!busy) dropTrack(event, track.id);
            }}
          >
            {drop?.id === track.id && (
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded bg-primary",
                  drop.after ? "-bottom-0.5" : "-top-0.5",
                )}
              />
            )}
            <span
              draggable={!busy}
              title="Drag to reorder"
              className="cursor-grab text-muted-foreground active:cursor-grabbing"
              onDragStart={(event) => {
                if (busy) {
                  event.preventDefault();
                  return;
                }
                event.dataTransfer.setData(dragType, track.id);
                event.dataTransfer.effectAllowed = "move";
                setDrag(track.id);
              }}
              onDragEnd={() => {
                setDrag(null);
                setDrop(null);
              }}
            >
              <GripVertical className="size-3.5" aria-hidden="true" />
            </span>
            <span
              aria-hidden="true"
              className={cn("grid size-7 place-items-center rounded", tileColors[index % tileColors.length])}
            >
              <Music2 className="size-3.5" />
            </span>
            <button
              type="button"
              className="min-w-0 rounded text-left focus-visible:outline-2 focus-visible:outline-ring"
              title={track.title}
              onClick={() =>
                void store.control("seek", {
                  positionMs: tracks.slice(0, index).reduce((sum, item) => sum + item.durationMs, 0),
                })
              }
            >
              <span className="block truncate text-xs font-medium">{track.title}</span>
              <span className="block truncate text-2xs text-muted-foreground">
                {[track.artist, !track.audioObjectKey && !track.soundcloudUrl && "Audio unavailable"]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </button>
            <span className="text-2xs text-muted-foreground tabular-nums">{formatTime(track.durationMs / 1000)}</span>
            <Menu>
              <MenuTrigger asChild>
                <IconButton label={`Actions for ${track.title}`} size="inline" variant="ghost" disabled={busy}>
                  <Ellipsis />
                </IconButton>
              </MenuTrigger>
              <MenuContent>
                <MenuItem
                  className="text-rose-300"
                  onSelect={() => {
                    if (project?.clips.some(({ occurrenceId }) => occurrenceId === track.id)) {
                      setAction({ kind: "track-remove", id: track.id, title: track.title });
                    } else {
                      void store.orderPlaylist(tracks.filter(({ id }) => id !== track.id).map(({ id }) => id));
                    }
                  }}
                >
                  Remove track
                </MenuItem>
              </MenuContent>
            </Menu>
          </li>
        ))}
        {active && !tracks.length && (
          <li className="px-2 py-2 text-xs text-muted-foreground">No tracks yet. Use Add tracks to get started.</li>
        )}
      </ol>
      {importOpen && project?.playlistName && (
        <SoundCloudImportDialog
          playlist={project.playlistName}
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setImportOpen(false);
            setAnalysisOpen(true);
          }}
        />
      )}
      {action && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !status.busy) setAction(null);
          }}
        >
          <DialogContent className="grid w-[min(92vw,26rem)] gap-3">
            <DialogTitle>
              {action.kind === "create"
                ? "New playlist"
                : action.kind === "rename"
                  ? "Rename playlist"
                  : action.kind === "delete"
                    ? "Delete playlist?"
                    : action.kind === "track-remove"
                      ? "Remove track?"
                      : "Upload an audio file"}
            </DialogTitle>
            {upload ? (
              <AddTrackForm
                busy={busy}
                add={async (file) => {
                  const uploaded = await store.addPlaylistTrack(file);
                  if (uploaded) {
                    setAction(null);
                    setAnalysisOpen(true);
                  }
                  return uploaded;
                }}
              />
            ) : (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitAction();
                }}
              >
                {destructive ? (
                  <DialogDescription className="text-xs text-muted-foreground">
                    {action.kind === "track-remove"
                      ? `Remove ${action.title} and its lighting clips from this playlist.`
                      : `Delete ${project?.playlistName} and clear its timeline assignments. Audio remains available to other playlists.`}
                  </DialogDescription>
                ) : (
                  <Input
                    aria-label="Playlist name"
                    placeholder="Playlist name"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setAction(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant={destructive ? "destructive" : "default"}
                    loading={status.busy}
                    disabled={busy || (!destructive && !name.trim())}
                  >
                    {action.kind === "create"
                      ? "Create playlist"
                      : action.kind === "rename"
                        ? "Rename"
                        : action.kind === "delete"
                          ? "Delete playlist"
                          : "Remove track"}
                  </Button>
                </div>
              </form>
            )}
            {status.error && (
              <p role="alert" className="text-destructive text-xs">
                {status.error}
              </p>
            )}
          </DialogContent>
        </Dialog>
      )}
      <PlaylistAnalysisDialog open={analysisOpen} onOpenChange={setAnalysisOpen} />
    </aside>
  );
}
