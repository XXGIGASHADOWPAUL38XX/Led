export type NumericArray = (number | NumericArray)[];

export function parseIntegerList(text: string, min: number): number[] {
  const values = JSON.parse(text);
  if (!Array.isArray(values) || values.some((value) => !Number.isSafeInteger(value) || value < min))
    throw Error(`Use a list of integers greater than or equal to ${min}.`);
  return values;
}

export function parseArrayShape(text: string): number[] {
  const shape = JSON.parse(text);
  if (
    !Array.isArray(shape) ||
    !shape.length ||
    shape.length > 16 ||
    shape.some((size) => !Number.isInteger(size) || size < 1 || size > 65536)
  )
    throw Error("Use 1–16 positive integer dimensions, at most 65536 each.");
  if (shape.reduce((product, size) => product * size, 1) > 4_194_304) throw Error("Shape exceeds 4,194,304 elements.");
  return shape;
}

export function arrayShape(value: unknown): number[] {
  if (typeof value === "number" && Number.isFinite(value)) return [];
  if (!Array.isArray(value)) throw Error("Use finite numbers and rectangular arrays only.");
  const shapes = value.map(arrayShape);
  if (shapes.some((shape) => String(shape) !== String(shapes[0])))
    throw Error("All rows must have matching dimensions.");
  return [value.length, ...(shapes[0] ?? [])];
}

export function parseNumericArray(
  text: string,
  original: NumericArray,
  { integer = false, min = -Infinity, max = Infinity } = {},
): NumericArray {
  const next = JSON.parse(text);
  if (!Array.isArray(next) || String(arrayShape(next)) !== String(arrayShape(original)))
    throw Error("Keep the existing array dimensions.");
  if (
    (next.flat(Infinity) as number[]).some(
      (number) => number < min || number > max || (integer && !Number.isInteger(number)),
    )
  )
    throw Error("Values must match the allowed range and number type.");
  return next;
}
