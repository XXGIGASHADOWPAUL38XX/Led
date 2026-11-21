import { Color, DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from "three";
import type { ArrayValue } from "@/api/protocol";
import { byte } from "./fixture-signals";

export class VideoPanelTexture {
  readonly texture: DataTexture;
  readonly spill = new Color(0, 0, 0);
  private readonly pixels: Uint8Array;
  private previous: ArrayValue | null = null;
  private demoOffset: number | null = null;

  constructor(
    private readonly rows: number,
    private readonly columns: number,
  ) {
    this.pixels = new Uint8Array(rows * columns * 4);
    for (let at = 3; at < this.pixels.length; at += 4) this.pixels[at] = 255;
    this.texture = new DataTexture(this.pixels, columns, rows, RGBAFormat);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  update(input: ArrayValue | null, demo: boolean, offset: number) {
    const demoOffset = demo ? offset : null;
    if (this.previous === input && this.demoOffset === demoOffset) return;
    this.previous = input;
    this.demoOffset = demoOffset;
    const { rows, columns, pixels } = this;
    const valid =
      input?.shape.length === 3 && input.shape[0] === rows && input.shape[1] === columns && input.shape[2] === 3;
    let red = 0,
      green = 0,
      blue = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const source = ((rows - y - 1) * columns + x) * 3;
        const target = (y * columns + x) * 4;
        const accent = demo
          ? Math.max(0, 1 - Math.abs(Math.sin((y / rows) * 12 + (x / columns) * 4 + offset * 0.65)) * 3)
          : 0;
        pixels[target] = valid ? byte(input.data[source]) : Math.round(accent * 145);
        pixels[target + 1] = valid ? byte(input.data[source + 1]) : Math.round(accent * 177);
        pixels[target + 2] = valid ? byte(input.data[source + 2]) : Math.round(accent * 246);
        red += pixels[target];
        green += pixels[target + 1];
        blue += pixels[target + 2];
      }
    }
    const scale = 1 / (255 * rows * columns);
    this.spill.setRGB(red * scale, green * scale, blue * scale, SRGBColorSpace).multiplyScalar(0.2);
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }
}
