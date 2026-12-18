import { SelectElement, type SelectElementProps } from "../elements/select-element";

export function StageSource({ disabled, options, ...props }: SelectElementProps) {
  return <SelectElement {...props} options={options} disabled={disabled || !options.length} />;
}
