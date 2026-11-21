import { useId, useState } from "react";
import { Input } from "@/components/ui/input";

export function AngleField({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (angle: number) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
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
        disabled={disabled}
        value={draft ?? String(value)}
        aria-invalid={invalid}
        aria-describedby={`${id}-help${invalid ? ` ${id}-error` : ""}`}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          if (valid && parsed !== value) onChange(parsed);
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
            setDraft(null);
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
