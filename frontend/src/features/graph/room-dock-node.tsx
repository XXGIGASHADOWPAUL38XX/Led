import { memo, useEffect, useRef } from "react";
import { useStore, useUpdateNodeInternals } from "@xyflow/react";
import { useBackendNode } from "@/api/hooks";
import { LiveNode } from "../nodes/live-node";
import { Terminal } from "./terminal";
import { NodeTerminalsContext } from "./node-terminals-context";
import { compactNodeHeight, dockCardWidth, dockScale, type DockSide } from "./room-dock-layout";

export type RoomDockData = { side: DockSide; collapsed: boolean; onHeight: (id: string, height: number) => void };
const DockCard = memo(LiveNode);

export const RoomDockNode = memo(function RoomDockNode({ id, dock }: { id: string; dock: RoomDockData }) {
  const { onHeight } = dock;
  const width = dockCardWidth(dock.collapsed);
  const scale = dockScale(dock.side, dock.collapsed);
  const node = useBackendNode(id);
  const zoom = useStore((state) => state.transform[2]);
  const full = useRef<HTMLDivElement>(null);
  const update = useUpdateNodeInternals();
  const portSignature = node?.ports.map((port) => `${port.direction}:${port.name}`).join("|");
  useEffect(() => {
    const element = full.current;
    if (!element) return;
    const measure = () => {
      if (element.offsetHeight) onHeight(id, element.offsetHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [id, onHeight]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => update(id));
    return () => cancelAnimationFrame(frame);
  }, [id, dock.collapsed, zoom, portSignature, update]);
  if (!node) return null;
  const inputs = node.ports.filter((port) => port.direction === "in");
  const outputs = node.ports.filter((port) => port.direction === "out");
  return (
    <div
      data-docked-node={id}
      data-dock-side={dock.side}
      data-collapsed={dock.collapsed}
      style={{ width: (width * scale) / zoom }}
    >
      <div
        className="pointer-events-auto absolute top-0 left-0 origin-top-left"
        style={{ width, transform: `scale(${scale / zoom})` }}
      >
        <NodeTerminalsContext value={!dock.collapsed}>
          <div ref={full} hidden={dock.collapsed}>
            <DockCard id={id} selected={false} fixed />
          </div>
        </NodeTerminalsContext>
        {dock.collapsed && (
          <div
            className="nodrag nopan nowheel"
            aria-label={`${id} terminals`}
            style={{ height: compactNodeHeight(node) }}
          >
            {Array.from({ length: Math.max(1, inputs.length, outputs.length) }, (_, index) => (
              <div key={index} className="flex h-6 items-center justify-between">
                {inputs[index] ? (
                  <Terminal endpoint={{ nodeId: id, element: inputs[index].name }} direction="input" />
                ) : (
                  <span className="w-3" />
                )}
                {outputs[index] ? (
                  <Terminal endpoint={{ nodeId: id, element: outputs[index].name }} direction="output" />
                ) : (
                  <span className="w-3" />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
