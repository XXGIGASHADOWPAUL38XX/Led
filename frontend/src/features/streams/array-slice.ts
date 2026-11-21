import type { SliceSelection } from "../../api/template.ts";

/** Project one axis of a row-major array without copying its samples. */
export function arraySlice(shape: readonly number[], selection?: SliceSelection) {
  const lastAxis = shape.length - 1;
  const axis = Math.min(selection?.axis ?? lastAxis, lastAxis);
  const indices = shape.map((size, dimension) => Math.min(selection?.indices[dimension] ?? 0, Math.max(0, size - 1)));
  let offset = 0;
  let stride = 1;
  let size = 1;
  for (let dimension = lastAxis; dimension >= 0; dimension--) {
    if (dimension === axis) stride = size;
    else offset += indices[dimension] * size;
    size *= shape[dimension];
  }
  return { axis, indices, offset, stride, length: size === 0 ? 0 : (shape[axis] ?? 1) };
}
