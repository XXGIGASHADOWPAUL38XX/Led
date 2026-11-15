import { Check, Plus } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { PlaylistPlayerProps } from "./playlist-player";

type Props = Pick<
  PlaylistPlayerProps,
  "tracks" | "query" | "onQueryChange" | "onSearch" | "results" | "onAdd" | "searching" | "error"
>;
export function TrackSearch({ tracks, query, onQueryChange, onSearch, results, onAdd, searching, error }: Props) {
  return (
    <>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(query.trim());
        }}
        className="flex flex-wrap gap-1.5"
      >
        <Input
          type="search"
          aria-label="Search music"
          placeholder="Find a track or artist…"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          className="h-8 min-w-32 flex-1"
        />
        <Button
          variant="outline"
          size="sm"
          type="submit"
          loading={searching}
          disabled={!query.trim()}
          className="px-2.5 text-2xs"
        >
          {searching ? "Searching…" : "Search"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
      {results !== null && (
        <section
          aria-label="Search results"
          aria-busy={searching}
          className="rounded-md border border-border bg-black/10 p-1"
        >
          {!results.length && (
            <p role="status" className="px-2 py-3 text-2xs text-muted-foreground">
              {searching ? "Searching…" : "No tracks found."}
            </p>
          )}
          <ul className="nowheel max-h-40 overflow-y-auto">
            {results.map((track) => {
              const added = tracks.some((item) => item.id === track.id);
              const downloading = track.downloadState === "downloading";
              return (
                <li
                  aria-busy={downloading}
                  key={track.id}
                  className="flex items-center gap-2 rounded p-2 hover:bg-white/5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-zinc-200">{track.title}</p>
                    <p className="mt-0.5 truncate text-2xs text-muted-foreground">{track.artist}</p>
                  </div>
                  <IconButton
                    variant="ghost"

                    disabled={added}
                    onClick={() => onAdd(track)}
                    label={`Add ${track.title}`}
                    className="text-violet-300"
                  >
                    {added ? <Check /> : <Plus />}
                  </IconButton>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
