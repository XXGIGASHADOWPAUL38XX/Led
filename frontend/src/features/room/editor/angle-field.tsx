import { useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

export function AngleField({ value, onChange }: { value: number; onChange: (angle: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const original = useRef(value);
  const parsed = draft === null || draft.trim() === "" ? null : Number(draft);
  const valid = parsed !== null && Number.isFinite(parsed);
  const invalid = draft !== null && !valid;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        Inclination (°)
      </label>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        value={draft ?? String(value)}
        aria-invalid={invalid}
        aria-describedby={`${id}-help${invalid ? ` ${id}-error` : ""}`}
        onFocus={() => {
          original.current = value;
        }}
        onChange={(event) => {
          const text = event.currentTarget.value;
          setDraft(text);
          const angle = Number(text);
          if (text.trim() && Number.isFinite(angle)) onChange(angle);
        }}
        onBlur={() => {
          if (invalid) onChange(original.current);
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onChange(original.current);
            setDraft(String(original.current));
          }
        }}
      />
      <p id={`${id}-help`} className="text-2xs text-muted-foreground">
        0° forward · 90° down · −90° up
      </p>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="text-destructive text-xs">
          Enter a finite angle.
        </p>
      )}
    </div>
  );
}
