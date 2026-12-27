import { useState } from "react";
import { useBackend } from "@/api/backend-context";
import { useGraph, usePlayer } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PlaylistPlayerSettings } from "@/features/player/playlist-player-settings";
import { TrackSearch } from "@/features/player/track-search";
import type { Track } from "@/features/player/music-player";
import { useSequencer, useShowProject, useShowStatus } from "../sequencer-context";

export function PlaylistPanel({ onImported }: { onImported: () => void }) {
  const backend = useBackend(),
    store = useSequencer(),
    project = useShowProject(),
    status = useShowStatus(),
    graph = useGraph();
  const [open, setOpen] = useState(false),
    [chosen, choose] = useState("");
  const source = project?.sources.find((source) => source.id === project.playerInstanceId) ?? null;
  const legacy = graph?.graph.nodes.filter((node) => node.type === "SCPlaylistPlayer") ?? [];
  const playerId = source?.id ?? (legacy.some((player) => player.id === chosen) ? chosen : (legacy[0]?.id ?? ""));
  const player = usePlayer(playerId);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[] | null>(null),
    [searching, setSearching] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Music
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          aria-describedby="show-music-help"
          className="max-h-[90vh] w-[min(92vw,600px)] overflow-auto"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogTitle className="text-sm font-semibold">Playlist player</DialogTitle>
          <p id="show-music-help" className="my-3 text-xs text-muted-foreground">
            This player owns the playlist for every template in this show.
          </p>
          <PlaylistPlayerSettings
            key={JSON.stringify(source)}
            source={source}
            disabled={status.disabled}
            onSave={async (source) => {
              const loaded = await store.configurePlayer(source);
              if (loaded) {
                setOpen(false);
                onImported();
              }
              return loaded;
            }}
          />
          {!source && legacy.length > 0 && (
            <div className="my-4 space-y-2">
              <p className="text-xs text-muted-foreground">Or adopt a loaded workspace playlist:</p>
              <Select value={playerId} onValueChange={choose} disabled={status.disabled}>
                <SelectTrigger aria-label="Source playlist" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {legacy.map((node) => (
                    <SelectItem key={node.id} value={node.id}>
                      {node.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {playerId && (
            <>
              <TrackSearch
                tracks={player?.tracks ?? []}
                query={query}
                onQueryChange={setQuery}
                results={results}
                searching={searching}
                onSearch={async (query) => {
                  setSearching(true);
                  try {
                    const found = await backend.playback.search(playerId, query);
                    if (found) setResults(found.tracks);
                  } finally {
                    setSearching(false);
                  }
                }}
                onAdd={(track) => {
                  void backend.playback.queue(playerId, track.id);
                }}
              />
              <p className="my-3 text-xs text-muted-foreground">
                {player?.loading ? "Loading music…" : `${player?.tracks.length ?? 0} tracks available`}
              </p>
              {!source && (
                <Button
                  disabled={!player?.tracks.length || status.disabled || player.loading}
                  loading={status.busy}
                  onClick={async () => {
                    if (await store.importPlaylist(playerId)) {
                      setOpen(false);
                      onImported();
                    }
                  }}
                >
                  Import music
                </Button>
              )}
            </>
          )}
          {status.error && (
            <p role="alert" className="text-destructive mt-3 text-xs">
              {status.error}
            </p>
          )}
          <Button className="mt-3" variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
