import type { ArrayValue } from "../../../api/protocol.ts";

const channel = (value: number) => (Number.isFinite(value) ? Math.min(255, Math.max(0, value)) / 255 : 0);

/** Read a complete matching frame; outdated shapes stay dark until their replacement arrives. */
export function visitLedOutputs(
  data: ArrayValue | null,
  brushes: ArrayValue | null,
  count: number,
  write: (index: number, red: number, green: number, blue: number, brightness: number) => void,
) {
  const ready =
    data?.shape.length === 1 &&
    data.shape[0] === count &&
    brushes?.shape.length === 2 &&
    brushes.shape[0] === count &&
    brushes.shape[1] === 4;
  for (let index = 0; index < count; index++) {
    if (!ready) {
      write(index, 0, 0, 0, 0);
      continue;
    }
    const at = index * 4,
      value = Number(data.data[index]);
    const brightness = Number.isFinite(value) ? Math.max(0, value) * channel(Number(brushes.data[at + 3])) : 0;
    write(
      index,
      channel(Number(brushes.data[at])),
      channel(Number(brushes.data[at + 1])),
      channel(Number(brushes.data[at + 2])),
      brightness,
    );
  }
}
