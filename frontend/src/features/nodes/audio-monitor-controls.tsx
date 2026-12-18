import { useCallback, useSyncExternalStore } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGraph } from "@/api/hooks";
import { useSequencer, useShowStatus } from "../sequencer/sequencer-context";

export function AudioMonitorControls({ nodeId, outputs }: { nodeId: string; outputs: Record<string, string> }) {
  const store = useSequencer();
  const roomId = useGraph()?.roomId;
  const { disabled } = useShowStatus();
  const selected = useSyncExternalStore(
    useCallback((listener) => store.subscribe("transport", listener), [store]),
    () => {
      const monitor = store.transport?.monitor;
      return roomId === store.roomId && monitor?.nodeId === nodeId && !monitor.offline
        ? `${monitor.element}:${monitor.ready ? "ready" : "pending"}`
        : "";
    },
    () => "",
  );

  if (!roomId) return null;
  return (
    <MonitorButtons
      outputs={outputs}
      selected={selected}
      disabled={disabled || roomId !== store.roomId}
      onSelect={(element) => void store.control("monitor", { monitor: { nodeId, element } })}
    />
  );
}

export function MonitorButtons({
  outputs,
  selected,
  disabled,
  unavailable,
  onSelect,
}: {
  outputs: Record<string, string>;
  selected: string;
  disabled: boolean;
  unavailable?: string[];
  onSelect: (element: string) => void;
}) {
  return (
    <div className="nodrag nopan flex flex-wrap gap-1" role="group" aria-label="Playback monitor">
      {Object.entries(outputs).map(([element, label]) => {
        const ready = selected === `${element}:ready`;
        const pending = selected === `${element}:pending`;
        const needsAnalysis = unavailable?.includes(element);
        return (
          <Button
            key={element}
            variant={ready || pending ? "default" : "outline"}
            size="sm"
            disabled={disabled || needsAnalysis}
            loading={pending}
            aria-label={`Monitor ${label}`}
            aria-pressed={ready || pending}
            title={
              needsAnalysis ? "Run analysis to listen to this stem" : pending ? "Waiting for stem audio" : undefined
            }
            onClick={() => onSelect(element)}
          >
            {!pending && <Volume2 />}
            {label}
          </Button>
        );
      })}
    </div>
  );
}
