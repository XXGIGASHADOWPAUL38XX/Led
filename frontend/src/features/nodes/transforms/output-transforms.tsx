import { useId, useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import type { GraphNode, NodeDescriptor } from "@/api/protocol";
import { PortView } from "../../streams/port-view";
import { SelectElement } from "../elements";

export type OutputTransforms = NonNullable<GraphNode["transforms"]>;
export type Step = OutputTransforms[string][number];
type Kind = Step["kind"];

const labels: Record<Kind, string> = {
  average: "Average",
  median: "Median",
  log1p: "Log (1 + x)",
  unit_sum: "Normalize sum",
  standard_deviation: "Standard deviation",
  nonzero_count: "Count nonzero",
  min: "Min",
  max: "Max",
  sum: "Sum",
  remap: "Remap range",
  slice: "Slice",
  select: "Select",
  clip: "Clip",
  threshold: "Threshold",
  power: "Power",
  reshape: "Reshape",
  transpose: "Transpose",
  reverse: "Reverse",
  window: "Window",
};

const kinds = Object.keys(labels) as Kind[];
const options = kinds.map((value) => ({ value, label: labels[value] }));

function defaultStep(kind: Kind, shape: number[]): Step {
  switch (kind) {
    case "remap":
      return { kind, inputRange: [0, 1], outputRange: [0, 1] };
    case "select":
      return { kind, axis: 0, index: 0 };
    case "clip":
      return { kind, min: 0, max: 1 };
    case "threshold":
      return { kind, cutoff: 0.5 };
    case "power":
      return { kind, exponent: 2 };
    case "slice":
    case "reverse":
      return { kind, axis: 0 };
    case "reshape":
      return { kind, shape: shape.length ? shape : [1] };
    case "window":
      return { kind, start: 0, end: 0 };
    default:
      return { kind };
  }
}

function StepFields({ step, change, microphoneInput }: { step: Step; change: (step: Step) => void; microphoneInput: boolean }) {
  const values = (label: string, value: number[] | null, set: (value: number[]) => void, placeholder?: string) => (
    <TransformField
      label={label}
      initial={value?.join(", ") ?? ""}
      placeholder={placeholder}
      commit={(text) => {
        const numbers = text.trim() ? text.split(",").map((part) => (part.trim() ? Number(part) : NaN)) : [];
        if (!numbers.every(Number.isFinite)) return false;
        set(numbers);
        return true;
      }}
    />
  );
  const number = (label: string, value: number | null, set: (value: number | null) => void, optional = false) => (
    <TransformField
      label={label}
      initial={value?.toString() ?? ""}
      commit={(text) => {
        if (!text.trim() && optional) {
          set(null);
          return true;
        }
        if (!text.trim() || !Number.isFinite(Number(text))) return false;
        set(Number(text));
        return true;
      }}
    />
  );
  switch (step.kind) {
    case "log1p":
    case "unit_sum":
    case "standard_deviation":
    case "nonzero_count":
      return null;
    case "average":
    case "median":
    case "min":
    case "max":
    case "sum":
    case "transpose":
      return values(
        step.kind === "transpose" ? "Axis order" : "Axis",
        step.axes ?? null,
        (axes) => change({ ...step, axes: axes.length ? axes : null }),
        step.kind === "transpose" ? "Reverse order" : "All",
      );
    case "select":
      return (
        <>
          {number("Axis", step.axis, (axis) => change({ ...step, axis: axis! }))}
          {number("Index", step.index, (index) => change({ ...step, index: index! }))}
        </>
      );
    case "clip":
      return (
        <>
          {number("Min", step.min, (min) => change({ ...step, min: min! }))}
          {number("Max", step.max, (max) => change({ ...step, max: max! }))}
        </>
      );
    case "threshold":
      return number("Cutoff", step.cutoff, (cutoff) => change({ ...step, cutoff: cutoff! }));
    case "power":
      return number("Exponent", step.exponent, (exponent) => change({ ...step, exponent: exponent! }));
    case "remap": {
      const range = (key: "inputRange" | "outputRange", label: string) => (
        <TransformField
          label={label}
          initial={step[key].join(", ")}
          commit={(text) => {
            const [a, b, ...rest] = text.split(",").map((part) => (part.trim() ? Number(part) : NaN));
            if (!Number.isFinite(a) || !Number.isFinite(b) || rest.length) return false;
            change({ ...step, [key]: [a, b] });
            return true;
          }}
        />
      );
      return (
        <>
          {range("inputRange", "Input range")}
          {range("outputRange", "Output range")}
        </>
      );
    }
    case "slice":
      return (
        <>
          {number("Axis", step.axis, (axis) => change({ ...step, axis: axis! }))}
          {number("Start", step.start ?? null, (start) => change({ ...step, start }), true)}
          {number("End", step.end ?? null, (end) => change({ ...step, end }), true)}
        </>
      );
    case "reverse":
      return number("Axis", step.axis, (axis) => change({ ...step, axis: axis! }));
    case "reshape":
      return values("Shape", step.shape, (shape) => change({ ...step, shape }));
    case "window":
      return (
        <TransformField
          label="Frame range"
          invalidMessage={microphoneInput ? "Enter an ordered frame range ending at 0 or earlier for microphone input." : undefined}
          initial={`${step.start ?? 0}:${step.end ?? 0}`}
          commit={(text) => {
            const range = /^\s*(-?\d+)\s*:\s*(-?\d+)\s*$/.exec(text);
            if (!range) return false;
            const start = Number(range[1]);
            const end = Number(range[2]);
            if (start < -1999 || end < -1000 || end > (microphoneInput ? 0 : 1000) || end < start || end - start >= 1000) return false;
            change({ ...step, start, end });
            return true;
          }}
        />
      );
  }
}

function TransformField({
  label,
  initial,
  placeholder,
  invalidMessage = "Enter valid numbers",
  commit,
}: {
  label: string;
  initial: string;
  placeholder?: string;
  invalidMessage?: string;
  commit: (text: string) => boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const [previous, setPrevious] = useState(initial);
  const [error, setError] = useState(false);
  const errorId = useId();
  if (previous !== initial) {
    setPrevious(initial);
    setDraft(initial);
    setError(false);
  }
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1 rounded border border-border px-1.5 focus-within:border-ring">
      <span className="max-w-[52%] shrink-0 truncate text-muted-foreground" title={label}>
        {label}
      </span>
      <Input
        aria-label={label}
        aria-invalid={error}
        aria-describedby={error ? errorId : undefined}
        title={error ? invalidMessage : undefined}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          if (draft !== initial) setError(!commit(draft));
          else setError(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        spellCheck={false}
        className="h-6 min-w-0 flex-1 border-0 bg-transparent px-0 text-right font-mono text-2xs shadow-none dark:bg-transparent"
      />
      {error && (
        <span id={errorId} className="sr-only">
          {invalidMessage}
        </span>
      )}
    </label>
  );
}

export function OutputTransformEditor({
  node,
  save,
  rowOutputs,
  shown,
}: {
  node: NodeDescriptor;
  save: (transforms: OutputTransforms) => Promise<unknown>;
  rowOutputs?: ReadonlySet<string>;
  shown: ReadonlySet<string>;
}) {
  const ports = node.ports.filter(
    ({ name, transformable }) => node.transforms?.[name]?.length || (transformable && rowOutputs?.has(name)),
  );
  const [output, setOutput] = useState("");
  const [draft, setDraft] = useState<Step[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!ports.length) return null;
  const port = ports.find(({ name }) => name === output) ?? ports[0];
  const chain = draft ?? node.transforms?.[port.name] ?? [];
  async function apply() {
    setPending(true);
    setError("");
    try {
      const transforms = { ...node.transforms, [port.name]: draft ?? chain };
      if (!transforms[port.name].length) delete transforms[port.name];
      if ((await save(transforms)) === undefined) setError("Could not apply transforms. Check the output connections.");
      else setDraft(null);
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="nodrag nopan space-y-2 rounded-md border border-border p-2 text-2xs">
      <summary className="cursor-pointer">{rowOutputs ? "Operation transforms" : "Base transforms"}</summary>
      {ports.length > 1 && (
        <SelectElement
          label="Output"
          value={port.name}
          disabled={pending || draft !== null}
          options={ports.map(({ name }) => ({ label: name, value: name }))}
          onValueChange={setOutput}
        />
      )}
      <TransformStepsEditor chain={chain} shape={port.shape} pending={pending} change={setDraft} microphoneInput={node.microphoneInput ?? false} />
      {!shown.has(port.name) && <PortView key={port.name} node={node} port={port} />}
      {draft && (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              setDraft(null);
              setError("");
            }}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            loading={pending}
            onClick={(event) => {
              if (!event.currentTarget.closest("details")?.querySelector('[aria-invalid="true"]')) void apply();
            }}
          >
            Apply
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </details>
  );
}

export function TransformStepsEditor({
  chain,
  shape,
  pending,
  change,
  microphoneInput,
}: {
  chain: Step[];
  shape: number[];
  pending: boolean;
  microphoneInput: boolean;
  change: (steps: Step[]) => void;
}) {
  const replace = (index: number, step: Step) => change(chain.map((value, i) => (i === index ? step : value)));
  const move = (index: number, offset: number) => {
    const next = [...chain];
    const other = index + offset;
    [next[index], next[other]] = [next[other], next[index]];
    change(next);
  };
  return (
    <>
      {chain.map((step, index) => (
        <div key={`${index}:${step.kind}`} className="space-y-1">
          <div className="flex items-center justify-between">
            <span
              title={
                step.kind === "window" && step.frameSource
                  ? `Frame clock · ${step.frameSource.nodeId}.${step.frameSource.element}`
                  : undefined
              }
            >
              {labels[step.kind]}
            </span>
            <div className="flex gap-0.5">
              <IconButton
                label={`Move ${labels[step.kind]} up`}
                disabled={pending || index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label={`Move ${labels[step.kind]} down`}
                disabled={pending || index === chain.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown />
              </IconButton>
              <IconButton
                label={`Remove ${labels[step.kind]}`}
                disabled={pending}
                onClick={() => change(chain.filter((_, i) => i !== index))}
              >
                <X />
              </IconButton>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <StepFields step={step} microphoneInput={microphoneInput} change={(next) => replace(index, next)} />
          </div>
        </div>
      ))}
      <SelectElement
        label="Add transform"
        value=""
        options={options}
        disabled={pending || chain.length >= 16}
        onValueChange={(kind) => change([...chain, defaultStep(kind as Kind, shape)])}
      />
    </>
  );
}
