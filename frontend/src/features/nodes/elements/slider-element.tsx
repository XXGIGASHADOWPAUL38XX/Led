import { Slider } from "@/components/ui/slider";
import { useId, useState } from "react";
import { CoreElement } from "./core-element";

export type SliderElementProps = {
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  onValueCommit?: () => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  unit?: string;
  scale?: "linear" | "logarithmic";
  disabled?: boolean;
};

export function SliderElement({
  label,
  value,
  onValueChange,
  onValueCommit,
  min,
  max,
  step = 1,
  integer = Number.isInteger(step),
  unit = "",
  scale = "linear",
  disabled = false,
}: SliderElementProps) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const formatted = new Intl.NumberFormat("en", { maximumFractionDigits: 6 }).format(value);

  const logarithmic = scale === "logarithmic";
  function changePosition(next: number) {
    if (min === undefined || max === undefined) return;
    const number = logarithmic ? min * (max / min) ** (next / 1000) : next;
    const snapped = Number((min + Math.round((number - min) / step) * step).toPrecision(12));
    onValueChange(Math.min(max, Math.max(min, snapped)));
  }

  function edit() {
    setDraft(String(value));
    setError("");
    setEditing(true);
  }

  function commit() {
    const input = draft.trim();
    const number = Number(/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(input) ? input.replaceAll(",", "") : input);
    if (!input || !Number.isFinite(number)) {
      setError("Enter a valid number.");
      return;
    }
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number));
    onValueChange(integer ? Math.round(clamped) : clamped);
    onValueCommit?.();
    setEditing(false);
    setError("");
  }

  return (
    <CoreElement id={id} label={label} disabled={disabled} error={error}>
      {min !== undefined && max !== undefined && (
        <Slider
          look="fill"
          min={logarithmic ? 0 : min}
          max={logarithmic ? 1000 : max}
          step={logarithmic ? 1 : step}
          value={[logarithmic ? (min === max ? 0 : (Math.log(value / min) / Math.log(max / min)) * 1000) : value]}
          disabled={disabled || editing}
          onValueChange={([next]) => changePosition(next)}
          onValueCommit={onValueCommit}
          thumbs={[
            {
              "aria-labelledby": `${id}-label`,
              "aria-valuemin": min,
              "aria-valuemax": max,
              "aria-valuenow": value,
              "aria-valuetext": `${formatted} ${unit}`.trim(),
            },
          ]}
        />
      )}
      {editing ? (
        <input
          id={id}
          aria-labelledby={`${id}-label`}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          inputMode="decimal"
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={commit}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              commit();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setEditing(false);
              setError("");
            }
          }}
          className="nodrag nopan absolute inset-y-1 right-1 z-20 w-24 rounded bg-[#14141d] px-2 text-right font-mono text-xs text-white ring-1 ring-violet-400/60 outline-none"
        />
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-label={`Edit ${label} value`}
          title="Click to type a value"
          onClick={edit}
          onDoubleClick={(event) => event.stopPropagation()}
          className="nodrag nopan absolute inset-y-0 right-0 z-20 min-w-20 rounded-r-md px-3 text-right font-mono text-xs text-zinc-100 tabular-nums transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300"
        >
          {formatted}
          {unit && <span className="ml-1 text-zinc-400">{unit}</span>}
        </button>
      )}
    </CoreElement>
  );
}
