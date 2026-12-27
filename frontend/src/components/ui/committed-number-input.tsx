import { useState } from "react";
import { Input } from "./input";

export function CommittedNumberInput({
  label,
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex min-w-0 items-center gap-1 text-2xs text-zinc-400">
      {label}
      <Input
        aria-label={label}
        type="number"
        step="any"
        min={min}
        max={max}
        disabled={disabled}
        value={draft ?? Number(value.toFixed(4))}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() && Number.isFinite(Number(draft)))
            onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Number(draft))));
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            setDraft(null);
          }
        }}
        className="min-w-0 px-2 py-1 font-mono text-2xs text-zinc-100"
      />
    </label>
  );
}
