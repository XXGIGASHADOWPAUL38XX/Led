import { useContext, useState, type ReactNode } from "react";
import { useArray } from "@/api/hooks";
import type { NodeDescriptor } from "@/api/protocol";
import { Terminal } from "@/features/graph/terminal";
import { MapStreamScope, mapStreamPort } from "@/features/streams/map-stream-scope";
import { IntervalSlider } from "../elements/interval-element";
import type { Step } from "./output-transforms";

type Remap = Extract<Step, { kind: "remap" }>;
type RangeKey = "inputRange" | "outputRange";
const ranges = ["inputRange", "outputRange"] as const;
export const remapPrefix = "@remap/";
const portName = (step: Remap, key: RangeKey, index: number) => `${remapPrefix}${step.id}/${key}/${index}`;

function useBoundValue(node: NodeDescriptor | undefined, name: string, fallback: number) {
  const scope = useContext(MapStreamScope);
  const id = node?.id ?? "";
  const port = node?.ports.find((item) => item.name === name);
  const data = useArray(scope?.mapper ?? id, mapStreamPort(scope, id, name), Boolean(port?.connected));
  const value = Number(data?.data[0]);
  return { port, value: Number.isFinite(value) ? value : fallback };
}

export function RemapTerminals({ node, chain }: { node: NodeDescriptor; chain: Step[] }) {
  const ports = chain.flatMap((step) =>
    step.kind === "remap"
      ? ranges.flatMap((key) =>
          [0, 1].map((index) => node.ports.find(({ name }) => name === portName(step, key, index))),
        )
      : [],
  );
  if (!ports.some(Boolean)) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {ports.map(
        (port) =>
          port && (
            <Terminal
              key={port.name}
              endpoint={{ nodeId: node.id, element: port.name }}
              direction="input"
              displayName={port.displayName}
            />
          ),
      )}
    </div>
  );
}

export function RemapRange({
  step,
  range,
  node,
  change,
  field,
}: {
  step: Remap;
  range: RangeKey;
  node?: NodeDescriptor;
  change: (step: Remap) => void;
  field: (name: string, value: number, commit: (value: number) => boolean, label: string) => ReactNode;
}) {
  const input = range === "inputRange";
  const label = input ? "Input range" : "Output range";
  const axis = input ? "x" : "y";
  const endpoints = [
    useBoundValue(node, portName(step, range, 0), step[range][0]),
    useBoundValue(node, portName(step, range, 1), step[range][1]),
  ];
  const values: [number, number] = [endpoints[0].value, endpoints[1].value];
  const locked: [boolean, boolean] = [Boolean(endpoints[0].port?.connected), Boolean(endpoints[1].port?.connected)];
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const span = Math.abs(values[1] - values[0]);
  const pad = (span || Math.max(1, Math.abs(values[0]))) / 4;
  const min = Math.min(...values) - pad;
  const max = Math.max(...values) + pad;
  const commit = (next: number[]) => {
    if (!next.every(Number.isFinite) || (input && next[0] === next[1])) return false;
    change({ ...step, [range]: next });
    return true;
  };
  return (
    <section aria-label={label} className="relative min-w-0 space-y-1 rounded border border-border p-1.5">
      <p className="text-muted-foreground">{label}</p>
      {max > min && Number.isFinite(max - min) && (
        <IntervalSlider
          label={label}
          ordered={false}
          names={["endpoint 1", "endpoint 2"]}
          locked={locked}
          min={min}
          max={max}
          step={(max - min) / 1000}
          value={drag ?? values}
          onValueChange={setDrag}
          onValueCommit={(next) => {
            const saved = next.map((value, index) => (locked[index] ? step[range][index] : value));
            if (saved.some((value, index) => value !== step[range][index])) commit(saved);
            setDrag(null);
          }}
        />
      )}
      <div className="flex gap-1">
        {endpoints.map(({ value, port }, index) => {
          const symbol = `${axis}${index === 0 ? "₁" : "₂"}`;
          const name = `${label} endpoint ${index + 1}`;
          return (
            <div className="min-w-0 flex-1" key={index}>
              {port?.connected ? (
                <span
                  aria-label={name}
                  className="flex h-6 justify-between rounded border border-sky-400/40 px-1.5 font-mono leading-5 text-sky-300"
                >
                  <span>{symbol}</span>
                  <span>{Number(value.toPrecision(6))}</span>
                </span>
              ) : (
                field(
                  symbol,
                  value,
                  (edited) => commit(step[range].map((old, i) => (index === i ? edited : old))),
                  name,
                )
              )}
              {node && port && (
                <Terminal
                  endpoint={{ nodeId: node.id, element: port.name }}
                  direction="input"
                  displayName={port.displayName}
                  className={`absolute -left-4 ${index === 0 ? "top-6" : "bottom-2"}`}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
