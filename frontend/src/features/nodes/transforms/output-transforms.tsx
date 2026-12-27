import { Fragment, useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { useBackend } from "@/api/backend-context";
import type { GraphNode, NodeDescriptor } from "@/api/protocol";
import { transformStepPort } from "@/api/transform-step-port";
import { PortView } from "../../streams/port-view";
import { SelectElement, SwitchElement } from "../elements";
import { RemapRange, RemapTerminals } from "./remap-range";

export type OutputTransforms = NonNullable<GraphNode["transforms"]>;
export type Step = OutputTransforms[string][number];
type Kind = Step["kind"];

const labels: Record<Kind, string> = {
  average: "Average",
  median: "Median",
  log1p: "Log (1 + x)",
  abs: "Abs",
  round: "Round",
  unit_sum: "Normalize sum",
  standard_deviation: "Standard deviation",
  normalize: "Normalize min–max",
  nonzero_count: "Count nonzero",
  min: "Min",
  argmin: "Argmin",
  max: "Max",
  argmax: "Argmax",
  first: "First",
  sum: "Sum",
  product: "Product",
  divide: "Divide",
  remap: "Remap range",
  slice: "Slice",
  select: "Select",
  clip: "Clip",
  threshold: "Threshold",
  peak_filter: "Peak Filter",
  interpolate_peak: "Interpolate peak",
  power: "Power",
  difference: "Difference",
  reshape: "Reshape",
  transpose: "Transpose",
  reverse: "Reverse",
  sort: "Sort",
  argsort: "Argsort",
  window: "Window",
};

const kinds = Object.keys(labels) as Kind[];
const options = kinds.map((value) => ({ value, label: labels[value] }));

function defaultStep(kind: Kind, shape: number[]): Step {
  switch (kind) {
    case "normalize":
    case "sort":
    case "argsort":
    case "argmin":
    case "argmax":
    case "interpolate_peak":
      return { kind, axis: -1 };
    case "remap":
      return { kind, id: crypto.randomUUID(), inputRange: [0, 1], outputRange: [0, 1] };
    case "select":
      return { kind, axis: 0, index: 0 };
    case "clip":
      return { kind, min: 0, max: 1 };
    case "threshold":
      return { kind, cutoff: 0.5 };
    case "peak_filter":
      return { kind, axis: -1, peaks: null };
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

function StepFields({
  step,
  change,
  microphoneInput,
  node,
}: {
  step: Step;
  change: (step: Step) => void;
  microphoneInput: boolean;
  node?: NodeDescriptor;
}) {
  const offline = useBackend().workspace === "offline";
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
    case "abs":
    case "round":
    case "unit_sum":
      return null;
    case "nonzero_count":
    case "average":
    case "standard_deviation":
    case "median":
    case "min":
    case "max":
    case "first":
    case "sum":
    case "product":
    case "divide":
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
    case "peak_filter":
      return (
        <>
          {number("Axis", step.axis ?? -1, (axis) => change({ ...step, axis: axis! }))}
          <TransformField
            label="Peaks"
            initial={step.peaks?.toString() ?? ""}
            placeholder="All"
            commit={(text) => {
              const peaks = Number(text);
              if (text.trim() && (!Number.isInteger(peaks) || peaks < 1 || peaks > 4096)) return false;
              change({ ...step, peaks: text.trim() ? peaks : null });
              return true;
            }}
          />
          <TransformField
            label="Neighbors per side"
            initial={String(step.neighbors ?? 1)}
            commit={(text) => {
              const neighbors = Number(text);
              if (!Number.isSafeInteger(neighbors) || neighbors < 1) return false;
              change({ ...step, neighbors });
              return true;
            }}
          />
        </>
      );
    case "power":
      return number("Exponent", step.exponent, (exponent) => change({ ...step, exponent: exponent! }));
    case "difference":
      return (
        <div className="min-w-0 flex-1">
          <SwitchElement label="Abs" checked={step.abs ?? true} onCheckedChange={(abs) => change({ ...step, abs })} />
        </div>
      );
    case "remap": {
      const field = (symbol: string, value: number, commit: (value: number) => boolean, name: string) => (
        <TransformField
          label={symbol}
          ariaLabel={name}
          initial={String(value)}
          commit={(text) => {
            return Boolean(text.trim()) && commit(Number(text));
          }}
        />
      );
      return (
        <div className="w-full space-y-1">
          <RemapRange step={step} range="inputRange" node={node} change={change} field={field} />
          <RemapRange step={step} range="outputRange" node={node} change={change} field={field} />
        </div>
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
    case "normalize":
    case "sort":
    case "argsort":
    case "argmin":
    case "argmax":
    case "interpolate_peak":
      return (
        <TransformField
          label="Axis"
          initial={String(step.axis ?? -1)}
          commit={(text) => {
            const axis = Number(text);
            if (!text.trim() || !Number.isSafeInteger(axis)) return false;
            change({ ...step, axis });
            return true;
          }}
        />
      );
    case "reshape":
      return values("Shape", step.shape, (shape) => change({ ...step, shape }));
    case "window": {
      const difference = step.mode === "difference";
      return (
        <>
          {offline && (
            <TransformField
              label="Time axis"
              initial={String(step.axis ?? -1)}
              commit={(text) => {
                const axis = Number(text);
                if (!text.trim() || !Number.isInteger(axis)) return false;
                change({ ...step, axis });
                return true;
              }}
            />
          )}
          <TransformField
            label="Frame range"
            invalidMessage={
              microphoneInput ? "Enter an ordered frame range ending at 0 or earlier for microphone input." : undefined
            }
            initial={`${step.start ?? 0}:${step.end ?? 0}`}
            commit={(text) => {
              const range = /^\s*(-?\d+)\s*:\s*(-?\d+)\s*$/.exec(text);
              if (!range) return false;
              const start = Number(range[1]);
              const end = Number(range[2]);
              const valid = difference
                ? start >= -10000 && start <= 0 && end >= 0 && end <= 10000
                : start >= -1999 &&
                  end >= -1000 &&
                  end <= (microphoneInput ? 0 : 1000) &&
                  end - start < 1000 &&
                  start <= end;
              if (!valid) return false;
              change({ ...step, start, end });
              return true;
            }}
          />
        </>
      );
    }
  }
}

function TransformField({
  label,
  ariaLabel,
  initial,
  placeholder,
  invalidMessage = "Enter valid numbers",
  commit,
}: {
  label: string;
  ariaLabel?: string;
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
        aria-label={ariaLabel ?? label}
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
}: {
  node: NodeDescriptor;
  save: (transforms: OutputTransforms) => Promise<unknown>;
  rowOutputs?: ReadonlySet<string>;
}) {
  const ports = node.ports.filter(
    ({ name, transformable }) => node.transforms?.[name]?.length || (transformable && rowOutputs?.has(name)),
  );
  const [output, setOutput] = useState("");
  const [draft, setDraft] = useState<Step[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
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
    <div className="space-y-1">
      <details
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
        className="nodrag nopan space-y-2 rounded-md border border-border p-2 text-2xs"
      >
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
        <TransformStepsEditor
          chain={chain}
          shape={port.shape}
          pending={pending}
          change={setDraft}
          microphoneInput={node.microphoneInput ?? false}
          preview={draft ? undefined : { node, port: port.name }}
          node={open ? node : undefined}
        />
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
      <RemapTerminals
        node={node}
        chain={Object.entries(node.transforms ?? {}).flatMap(([name, steps]) =>
          open && name === port.name ? [] : steps,
        )}
      />
    </div>
  );
}

export function TransformStepsEditor({
  chain,
  shape,
  pending,
  change,
  microphoneInput,
  preview,
  node,
}: {
  chain: Step[];
  shape: number[];
  pending: boolean;
  microphoneInput: boolean;
  preview?: { node: NodeDescriptor; port: string };
  node?: NodeDescriptor;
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
      {chain.map((step, index) => {
        const key = step.kind === "remap" && step.id ? step.id : `${index}:${step.kind}`;
        const stageShape = preview?.node.transformStepShapes?.[preview.port]?.[index];
        const row = (toggle?: ReactNode) => (
          <div className="space-y-1">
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
                {toggle}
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
              <StepFields
                step={step}
                node={node}
                microphoneInput={microphoneInput}
                change={(next) => replace(index, next)}
              />
            </div>
          </div>
        );
        return preview && stageShape ? (
          <PortView
            key={key}
            node={preview.node}
            port={{
              name: transformStepPort(preview.port, index),
              direction: "out",
              displayName: `${labels[step.kind]} output`,
              shape: stageShape,
            }}
            header={row}
          />
        ) : (
          <Fragment key={key}>{row()}</Fragment>
        );
      })}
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
