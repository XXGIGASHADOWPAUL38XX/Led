import { createContext, useContext } from "react";
import { BackendContext } from "@/api/backend-context";
import type { BackendStore } from "@/api/store";
import type { NodeDescriptor } from "@/api/protocol";
import { MonitorButtons } from "@/features/nodes/audio-monitor-controls";
import { trackOffsets } from "@/features/sequencer/models/schedule";
import { useSequencer, useShowProject, useShowStatus, useShowTransport } from "@/features/sequencer/sequencer-context";
import type { OfflineTrackSelection } from "./offline-track-playback";
import type { OfflineViewSnapshot } from "./offline-run-controls";

export const OfflineStemContext = createContext<{
  online: BackendStore;
  track?: OfflineTrackSelection;
  analysis?: OfflineViewSnapshot;
} | null>(null);

export function OfflineStemControls({ node, outputs }: { node: NodeDescriptor; outputs: Record<string, string> }) {
  const scope = useContext(OfflineStemContext);
  const available = {
    mix: "Mix",
    ...Object.fromEntries(
      Object.entries(outputs).filter(([name]) =>
        node.ports.some((port) => port.direction === "out" && port.name === name),
      ),
    ),
  };
  if (!scope?.track) {
    return <MonitorButtons outputs={available} selected="" disabled onSelect={() => {}} />;
  }
  return (
    <BackendContext value={scope.online}>
      <StemControls track={scope.track} nodeId={node.id} outputs={available} analysis={scope.analysis} />
    </BackendContext>
  );
}

function StemControls({
  track,
  nodeId,
  outputs,
  analysis,
}: {
  track: OfflineTrackSelection;
  nodeId: string;
  outputs: Record<string, string>;
  analysis?: OfflineViewSnapshot;
}) {
  const store = useSequencer();
  const project = useShowProject();
  const status = useShowStatus();
  const transport = useShowTransport();
  const match = trackOffsets(project?.tracks ?? []).find((item) => item.track.id === track.trackId);
  const active = transport?.occurrenceId === track.trackId;
  const monitor = active ? transport?.monitor : null;
  const selected =
    monitor?.offline && monitor.nodeId === nodeId
      ? `${monitor.element}:${monitor.ready ? "ready" : "pending"}`
      : active && !monitor
        ? "mix:ready"
        : "";

  async function select(element: string) {
    if (!match || store.roomId !== track.roomId) return;
    if (
      !(await store.monitorOffline(track.trackId, element === "mix" ? null : { nodeId, element }, analysis?.analysisId))
    )
      return;
    if (!active && !(await store.control("seek", { positionMs: match.offset }))) return;
    if (!store.transport?.playing) await store.control("play");
  }

  return (
    <MonitorButtons
      outputs={outputs}
      selected={selected}
      disabled={status.disabled || !match || store.roomId !== track.roomId}
      unavailable={Object.keys(outputs).filter((name) => name !== "mix" && !analysis?.frames[nodeId]?.[name])}
      onSelect={(element) => void select(element)}
    />
  );
}
