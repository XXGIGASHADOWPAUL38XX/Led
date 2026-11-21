import { DataTexture, Euler, FloatType, Matrix4, RGBAFormat } from "three";
import type { LedsBandElement } from "../elements/main/leds-band-element.ts";
import { ledPosition } from "../elements/sub/led-light-element.ts";

/** One linear RGB texel per LED; no spatial averaging or per-LED scene lights. */
export class BandLighting {
  readonly count: number;
  readonly length: number;
  readonly positions: [number, number, number][];
  readonly data: Float32Array;
  readonly texture: DataTexture;
  readonly matrix = new Matrix4();
  revision = 0;
  private changed = false;
  private readonly rotation = new Euler();

  constructor(count: number, length: number) {
    this.count = count;
    this.length = length;
    this.positions = Array.from({ length: count }, (_, index) => {
      const [x, y] = ledPosition(index, count, length);
      return [x, y, 0.15];
    });
    this.data = new Float32Array(count * 4);
    this.texture = new DataTexture(this.data, count, 1, RGBAFormat, FloatType);
    this.texture.needsUpdate = true;
  }

  setPlacement(element: LedsBandElement) {
    this.matrix.makeRotationFromEuler(this.rotation.set(...element.rotation)).setPosition(...element.position);
  }

  add(index: number, red: number, green: number, blue: number, brightness: number) {
    const gain = Math.min(brightness, 4);
    const offset = index * 4;
    this.write(offset, red * gain);
    this.write(offset + 1, green * gain);
    this.write(offset + 2, blue * gain);
  }

  private write(offset: number, energy: number) {
    const value = Math.fround(energy);
    if (this.data[offset] !== value) {
      this.data[offset] = value;
      this.changed = true;
    }
  }

  commit() {
    if (!this.changed) return;
    this.texture.needsUpdate = true;
    this.revision++;
    this.changed = false;
  }

  dispose() {
    this.texture.dispose();
  }
}
