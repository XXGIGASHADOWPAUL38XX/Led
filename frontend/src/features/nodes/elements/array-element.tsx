import { Textarea } from "@/components/ui/textarea";
import { useId, useState } from "react";
import { CoreElement } from "./core-element";

import {
  arrayShape,
  parseArrayShape,
  parseIntegerList,
  parseNumericArray,
  type NumericArray,
} from "../../../lib/arrays/array-values";
export type { NumericArray } from "../../../lib/arrays/array-values";

export type ArrayElementProps = {
  label: string;
  value: NumericArray;
  onValueChange: (value: NumericArray) => void;
  integer?: boolean;
  min?: number;
  max?: number;
  disabled?: boolean;
  shape?: boolean;
  integerList?: boolean;
};

export function ArrayElement({
  label,
  value,
  onValueChange,
  integer = false,
  min = -Infinity,
  max = Infinity,
  disabled = false,
  shape = false,
  integerList = false,
}: ArrayElementProps) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  function apply() {
    try {
      const next = integerList
        ? parseIntegerList(draft, min)
        : shape
          ? parseArrayShape(draft)
          : parseNumericArray(draft, value, { integer, min, max });
      onValueChange(next);
      setEditing(false);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Invalid array.");
    }
  }
  return (
    <div className="space-y-1.5">
      <CoreElement id={id} label={label} disabled={disabled} error={error}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setDraft(JSON.stringify(value));
            setError("");
            setEditing(!editing);
          }}
          aria-expanded={editing}
          aria-controls={`${id}-editor`}
          className="absolute inset-0 rounded-[inherit] pr-3 text-right font-mono text-2xs text-violet-300 outline-violet-400"
        >
          {integerList ? `${value.length} offsets` : (shape ? value : arrayShape(value)).join(" × ")} · Edit
        </button>
      </CoreElement>
      {editing && (
        <fieldset disabled={disabled} id={`${id}-editor`} className="space-y-1.5">
          <Textarea
            aria-label={`Edit ${label}`}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={apply}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                apply();
              }
            }}
            className="h-24 p-2 font-mono text-zinc-300"
          />
          <p className="text-2xs text-muted-foreground">Commit on blur or ⌘Enter</p>
        </fieldset>
      )}
    </div>
  );
}
