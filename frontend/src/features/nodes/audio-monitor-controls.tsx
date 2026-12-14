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
      return roomId === store.roomId && monitor?.nodeId === nodeId
        ? `${monitor.element}:${monitor.ready ? "ready" : "pending"}`
        : "";
    },
    () => "",
  );

  if (!roomId) return null;
  return (
    <div className="nodrag nopan flex flex-wrap gap-1" role="group" aria-label="Playback monitor">
      {Object.entries(outputs).map(([element, label]) => {
        const ready = selected === `${element}:ready`;
        const pending = selected === `${element}:pending`;
        return (
          <Button
            key={element}
            variant={ready || pending ? "default" : "outline"}
            size="sm"
            disabled={disabled || roomId !== store.roomId}
            loading={pending}
            aria-label={`Monitor ${label}`}
            aria-pressed={ready || pending}
            title={pending ? "Waiting for stem audio" : undefined}
            onClick={() => void store.control("monitor", { monitor: { nodeId, element } })}
          >
            {!pending && <Volume2 />}
            {label}
          </Button>
        );
      })}
    </div>
  );
}
