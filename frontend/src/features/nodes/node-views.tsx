import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useBackend } from "@/api/backend-context";
import { useQuery } from "@tanstack/react-query";
import { usePlayer } from "@/api/hooks";
import type { NodeDescriptor } from "@/api/protocol";
import type { ViewDefinition } from "./definition";
import { DataElement, PlaylistPlayer, SelectElement } from "./elements";
import { PortView } from "../streams/port-view";

export function ArrayPortInspector({ node, shown }: { node: NodeDescriptor; shown: ReadonlySet<string> }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const ports = node.ports.filter((port) => port.shape.length > 0 && !shown.has(port.name));
  const port = ports.find((port) => port.name === selected) ?? ports[0];
  if (!port) return null;
  return (
    <details
      className="nodrag nopan space-y-2 border-t border-white/5 pt-2 text-2xs text-muted-foreground"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer">Inspect array</summary>
      {open && (
        <>
          {ports.length > 1 && (
            <SelectElement
              label="Array port"
              value={port.name}
              options={ports.map(({ name }) => ({ value: name, label: name }))}
              onValueChange={setSelected}
            />
          )}
          <PortView key={port.name} node={node} port={port} initiallyOpen />
        </>
      )}
    </details>
  );
}

function LivePlaylist({ nodeId }: { nodeId: string }) {
  const backend = useBackend();
  const player = usePlayer(nodeId);
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  // Each submitted query is cached per player; search runs on the backend, which also vets what can be queued.
  const search = useQuery({
    queryKey: ["player-search", nodeId, submitted],
    queryFn: () => backend.playback.search(nodeId, submitted),
    enabled: Boolean(submitted),
    staleTime: 60_000,
  });
  return (
    <div className="space-y-2">
      <Button
        disabled={player?.loading && !player.tracks.some((track) => track.loaded)}
        onClick={() => {
          void backend.playback.play(nodeId);
        }}
      >
        {player?.loading && !player.tracks.length ? "Loading playlist…" : "Load playlist / play"}
      </Button>
      <PlaylistPlayer
        loading={player?.loading ?? false}
        tracks={player?.tracks ?? []}
        activeTrackId={player?.activeTrackId ?? null}
        playing={player?.playing ?? false}
        position={player?.position ?? 0}
        duration={player?.duration ?? 0}
        onPlay={(trackId) => {
          void backend.playback.play(nodeId, trackId);
        }}
        onPause={() => {
          void backend.playback.pause(nodeId);
        }}
        onSeek={(position) => backend.playback.seek(nodeId, position)}
        onAdd={(track) => {
          void backend.playback.queue(nodeId, track.id);
        }}
        onRemove={(trackId) => {
          void backend.playback.unqueue(nodeId, trackId);
        }}
        query={query}
        onQueryChange={setQuery}
        searching={search.isFetching}
        results={search.data?.tracks ?? null}
        onSearch={setSubmitted}
      />
    </div>
  );
}

export function NodeView({
  node,
  view,
  hidePort = false,
}: {
  node: NodeDescriptor;
  view: ViewDefinition;
  hidePort?: boolean;
}) {
  if (view.kind === "playlist") return <LivePlaylist nodeId={node.id} />;
  const port = node.ports.find((port) => port.name === view.data);
  if (!port) return null;
  return (
    <div className="space-y-2 border-t border-white/5 pt-2">
      {!hidePort && (
        <DataElement
          label={view.label ?? port.name}
          endpoint={{ nodeId: node.id, element: port.name }}
          direction={port.direction === "out" ? "output" : "input"}
          shape={port.shape}
          unit={view.unit}
        />
      )}
      <PortView node={node} port={port} metadata={view} />
    </div>
  );
}
