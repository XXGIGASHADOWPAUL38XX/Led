import { useState } from "react";
import { isArrayValue, type ArrayValue, type NodeDescriptor } from "@/api/protocol";
import { Button } from "@/components/ui/button";
import { Terminal } from "../../graph/terminal";
import { SequenceElement, SliderElement, SwitchElement } from "../elements";
import { ReferenceControl, type Reference } from "./reference-control";

type StackGroup = { inputs: StackInput[]; axis: number; broadcast: boolean };
export type StackInput = StackGroup | Reference | ArrayValue | number | boolean | number[];

function isGroup(input: StackInput): input is StackGroup {
  return input !== null && typeof input === "object" && "inputs" in input;
}

function reference(input: StackInput): Reference {
  return input !== null && typeof input === "object" && "nodeId" in input ? input : null;
}

function StackWires({
  node,
  inputs,
  prefix = "input_",
}: {
  node: NodeDescriptor;
  inputs: StackInput[];
  prefix?: string;
}) {
  return inputs.map((input, index) => {
    const name = `${prefix}${index}`;
    if (isGroup(input))
      return (
        <div key={name} className="space-y-1 rounded border border-border py-1">
          <p className="px-2 text-2xs text-muted-foreground">
            Group {index + 1} · axis {input.axis}
          </p>
          <StackWires node={node} inputs={input.inputs} prefix={`${name}_`} />
        </div>
      );

    const source = reference(input);
    return (
      <div key={name} className="relative min-w-0 px-2 py-1 text-xs">
        {node.ports.some((port) => port.name === name) && (
          <Terminal
            endpoint={{ nodeId: node.id, element: name }}
            direction="input"
            className="absolute top-1.5 -left-5"
          />
        )}
        <p className="truncate" title={source ? `${source.nodeId}.${source.element}` : undefined}>
          {source ? `${source.nodeId} · ${source.element}` : input === null ? "Unconnected" : "Constant"}
        </p>
      </div>
    );
  });
}

function StackItems({
  nodeId,
  inputs,
  onChange,
}: {
  nodeId: string;
  inputs: StackInput[];
  onChange: (inputs: StackInput[]) => void;
}) {
  return (
    <SequenceElement
      label="Inputs"
      value={inputs}
      onValueChange={onChange}
      createItem={() => null}
      addLabel="Add input"
      extraActions={
        <Button
          variant="outline"
          className="mt-1 w-full"
          onClick={() => onChange([...inputs, { inputs: [], axis: -1, broadcast: false }])}
        >
          Add group
        </Button>
      }
      renderItem={(input, index, set) =>
        isGroup(input) ? (
          <div className="space-y-2">
            <SliderElement
              label={`Group ${index + 1} axis`}
              value={input.axis}
              onValueChange={(axis) => set({ ...input, axis })}
              min={-16}
              max={15}
            />
            <SwitchElement
              label="Broadcast inputs"
              checked={input.broadcast}
              onCheckedChange={(broadcast) => set({ ...input, broadcast })}
            />
            <StackItems nodeId={nodeId} inputs={input.inputs} onChange={(inputs) => set({ ...input, inputs })} />
          </div>
        ) : (
          <>
            {input !== null && !reference(input) && (
              <p className="px-1 text-2xs text-muted-foreground">
                Constant{isArrayValue(input) && ` · ${input.shape.join(" × ")}`}
              </p>
            )}
            <ReferenceControl
              nodeId={nodeId}
              field={{ name: `input_${index}`, label: `Input ${index + 1}`, control: "reference" }}
              value={reference(input)}
              onChange={set}
            />
          </>
        )
      }
    />
  );
}

export function StackControl({
  node,
  saved,
  disabled,
  onApply,
}: {
  node: NodeDescriptor;
  saved: StackInput[];
  disabled?: boolean;
  onApply: (inputs: StackInput[]) => void;
}) {
  const [edit, setEdit] = useState<{ base: StackInput[]; inputs: StackInput[] } | null>(null);
  const draft = edit?.base === saved ? edit.inputs : null;
  return (
    <div className="space-y-1">
      <StackWires node={node} inputs={saved} />
      <div className="relative flex items-center justify-between gap-2 px-2 py-1">
        <Terminal
          endpoint={{ nodeId: node.id, element: "add_element" }}
          direction="input"
          className="absolute top-2 -left-5"
        />
        <span className="text-2xs text-muted-foreground">Drag an output to add an input</span>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || draft !== null}
          onClick={() => setEdit({ base: saved, inputs: saved })}
        >
          Edit stack
        </Button>
      </div>
      {draft && (
        <fieldset disabled={disabled} className="space-y-2">
          <StackItems nodeId={node.id} inputs={draft} onChange={(inputs) => setEdit({ base: saved, inputs })} />
          <div className="flex gap-2">
            <Button size="sm" disabled={draft === saved} onClick={() => onApply(draft)}>
              Apply stack
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEdit(null)}>
              Cancel
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
