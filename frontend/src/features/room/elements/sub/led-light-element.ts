export const ledPosition = (index: number, count: number, length: number): [number, number, number] => [
  count === 1 ? 0 : (index / (count - 1) - 0.5) * length,
  0,
  0,
];

/** A band's internal child has local geometry, without room membership or an editor entry. */
export class LedLightElement {
  readonly index: number;
  readonly position: [number, number, number];
  readonly radius: number;

  constructor(index: number, count: number, length: number) {
    this.index = index;
    this.position = ledPosition(index, count, length);
    this.radius = Math.min(0.05, length / (count * 3));
  }
}
