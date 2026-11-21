import type { SliceSelection } from "@/api/template";
import { SelectElement, SliderElement } from "./elements";

export function ArraySliceControls({
  shape,
  axis,
  indices,
  onChange,
}: SliceSelection & {
  shape: readonly number[];
  onChange: (slice: SliceSelection) => void;
}) {
  return (
    <div className="nodrag nopan space-y-1.5 px-2 pb-2">
      <SelectElement
        label="Plot axis"
        value={String(axis)}
        options={shape.map((size, index) => ({ value: String(index), label: `Axis ${index + 1} (${size})` }))}
        onValueChange={(value) => onChange({ axis: Number(value), indices })}
      />
      {shape.map((size, index) =>
        index !== axis && size > 1 ? (
          <SliderElement
            key={index}
            label={shape.length === 2 && index === 0 ? "Group" : `Axis ${index + 1} index`}
            value={indices[index] + 1}
            min={1}
            max={size}
            onValueChange={(value) =>
              onChange({
                axis,
                indices: indices.map((selected, dimension) => (dimension === index ? value - 1 : selected)),
              })
            }
          />
        ) : null,
      )}
    </div>
  );
}
