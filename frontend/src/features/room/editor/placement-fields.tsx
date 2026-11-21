import { Input } from "@/components/ui/input";

type Vector = readonly [number, number, number];

export function FixtureNumber({
  name,
  label,
  value,
  min,
  max,
  step = "any",
}: {
  name: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: string | number;
}) {
  return (
    <label className="block space-y-1 text-xs text-muted-foreground">
      {label}
      <Input key={value} name={name} type="number" defaultValue={value} min={min} max={max} step={step} required />
    </label>
  );
}

const axes = ["x", "y", "z"] as const;

function VectorFields({
  name,
  label,
  values,
  labels,
  min,
  max,
}: {
  name: string;
  label: string;
  values: Vector;
  labels: string[];
  min?: number;
  max?: number;
}) {
  return (
    <fieldset className="grid grid-cols-3 gap-2">
      <legend className="mb-1 text-xs">{label}</legend>
      {axes.map((axis, i) => (
        <FixtureNumber key={axis} name={`${name}-${axis}`} label={labels[i]} value={values[i]} min={min} max={max} />
      ))}
    </fieldset>
  );
}

export function PlacementFields({ position, rotation, size }: { position: Vector; rotation?: Vector; size?: Vector }) {
  return (
    <>
      <VectorFields name="position" label="Position (m)" values={position} labels={["X", "Y", "Z"]} />
      {rotation && (
        <VectorFields
          name="rotation"
          label="Mounting rotation (°)"
          values={rotation}
          labels={["Pitch", "Yaw", "Roll"]}
        />
      )}
      {size && (
        <VectorFields
          name="size"
          label="Size (m)"
          values={size}
          labels={["Width", "Height", "Depth"]}
          min={0.01}
          max={60}
        />
      )}
    </>
  );
}
