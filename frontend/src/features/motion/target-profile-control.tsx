import { useState } from "react";
import { CurveEditor } from "@/components/curves/curve-editor";
import { Button } from "@/components/ui/button";
import type { CurveValue } from "@/lib/curves/curve";
import { SliderElement } from "@/features/nodes/elements/slider-element";
import { makeTargetProfile, type TargetProfile } from "./target-profile";

const presets = {
  line: "Line",
  curved: "Curved line",
  saw: "Sawline",
  square: "Square line",
  random: "Mirrored random",
  custom: "Custom line",
} satisfies Record<TargetProfile["kind"], string>;

const countLabels = {
  curved: "Curves",
  saw: "Spikes",
  square: "Steps",
  random: "Points per side",
};

export function TargetProfileControl({
  label,
  profile,
  onChange,
  disabled,
}: {
  label: string;
  profile: TargetProfile;
  onChange: (profile: TargetProfile) => void;
  disabled: boolean;
}) {
  const [ids, setIds] = useState<string[] | null>(null);
  const { kind, points, slopes } = profile;
  const curve = { points, slopes, ids: ids ?? points.map((_, i) => `p${i}`) };
  const change = (values: Partial<TargetProfile>) => onChange(makeTargetProfile({ ...profile, ...values }));
  const select = (kind: TargetProfile["kind"]) => {
    setIds(null);
    change({ kind });
  };
  function edit({ points, slopes, ids }: CurveValue) {
    setIds(ids);
    change({ points, slopes });
  }
  return (
    <section className="space-y-2" aria-label={label}>
      <h3 className="text-xs font-medium">{label}</h3>
      <div className="grid grid-cols-2 gap-1">
        {(Object.keys(presets) as TargetProfile["kind"][]).map((preset) => (
          <Button
            key={preset}
            size="sm"
            variant={kind === preset ? "default" : "outline"}
            aria-pressed={kind === preset}
            disabled={disabled}
            onClick={() => select(preset)}
          >
            {presets[preset]}
          </Button>
        ))}
      </div>
      {kind !== "line" && (
        <SliderElement
          label="Height"
          unit="m"
          min={0}
          max={100}
          step={0.1}
          value={profile.height}
          disabled={disabled}
          onValueChange={(height) => change({ height })}
        />
      )}
      {kind !== "line" && kind !== "custom" && (
        <SliderElement
          label={countLabels[kind]}
          min={1}
          max={12}
          value={profile.count}
          disabled={disabled}
          onValueChange={(count) => change({ count })}
        />
      )}
      {kind === "curved" && (
        <SliderElement
          label="Bend"
          min={-1}
          max={1}
          step={0.05}
          value={profile.bend}
          disabled={disabled}
          onValueChange={(bend) => change({ bend })}
        />
      )}
      {kind === "random" && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => change({ seed: crypto.getRandomValues(new Uint32Array(1))[0] })}
        >
          Reshuffle
        </Button>
      )}
      {kind === "custom" && (
        <CurveEditor
          label="Target curve"
          value={points}
          curve={curve}
          onCurveChange={edit}
          linked={(index, axis) => axis !== "slope" && (index === 0 || index === points.length - 1)}
          maxPoints={128}
          disabled={disabled}
        />
      )}
    </section>
  );
}
