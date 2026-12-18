import { useId, type ReactNode } from "react";
import { CoreElement } from "./core-element";
import type { Endpoint } from "@/api/protocol";
import { Terminal } from "../../graph/terminal";

export type DataElementProps = {
  label: string;
  direction: "input" | "output";
  shape: readonly number[];
  unit?: string;
  endpoint?: Endpoint;
  action?: ReactNode;
};

export function DataElement({ label, direction, shape, unit, endpoint, action }: DataElementProps) {
  const id = useId();
  return (
    <CoreElement id={id} label={label}>
      <Terminal
        endpoint={endpoint}
        direction={direction}
        className={`absolute top-1/2 -translate-y-1/2 ${direction === "input" ? "-left-5" : "-right-5"}`}
      />
      <span
        aria-labelledby={`${id}-label`}
        className="absolute inset-y-0 right-3 flex items-center gap-2 font-mono text-2xs text-muted-foreground"
      >
        <span>{shape.join(" × ")}</span>
        {unit && <span>{unit}</span>}
        {action}
      </span>
    </CoreElement>
  );
}
