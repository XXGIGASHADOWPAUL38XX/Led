import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { BandLighting } from "./band-lighting.ts";
import { LedsBandElement } from "../elements/main/leds-band-element.ts";

test("all 180 LEDs retain independent positions, colors, and brightness", () => {
  const lighting = new BandLighting(180, 10);
  assert.equal(lighting.count, 180);
  assert.equal(lighting.texture.image.width, 180);
  for (let index = 0; index < 180; index++) lighting.add(index, index < 90 ? 1 : 0, 0, index >= 90 ? 1 : 0, 1);
  lighting.commit();
  for (let index = 0; index < 180; index++)
    assert.deepEqual(Array.from(lighting.data.slice(index * 4, index * 4 + 3)), index < 90 ? [1, 0, 0] : [0, 0, 1]);
  assert.deepEqual(lighting.positions[0], [-5, 0, 0.15]);
  assert.deepEqual(lighting.positions[179], [5, 0, 0.15]);
  lighting.add(22, 0, 1, 0, 0.25);
  lighting.commit();
  assert.equal(lighting.data[22 * 4 + 1], 0.25);
  assert.equal(lighting.data[23 * 4 + 1], 0);
  lighting.add(22, 0, 1, 0, 0);
  lighting.commit();
  assert.equal(lighting.data[22 * 4 + 1], 0);
  lighting.dispose();
});

test("unchanged streamed values avoid texture uploads and revisions, including float conversion", () => {
  const lighting = new BandLighting(1, 10);
  lighting.add(0, 0.123456789, 0.2, 0.4, 0.3456789);
  lighting.commit();
  const revision = lighting.revision,
    textureVersion = lighting.texture.version;
  lighting.add(0, 0.123456789, 0.2, 0.4, 0.3456789);
  lighting.commit();
  assert.equal(lighting.revision, revision);
  assert.equal(lighting.texture.version, textureVersion);
  lighting.add(0, 0, 0, 0, 1);
  lighting.commit();
  assert.ok(lighting.data.every((value) => value === 0));
  lighting.dispose();
});

test("inclination transforms individual light origins and direction consistently with the visible band", () => {
  const lighting = new BandLighting(1, 10);
  lighting.setPlacement(new LedsBandElement("lights", "default", [0, 2, -5], 90));
  const origin = new Vector3(...lighting.positions[0]).applyMatrix4(lighting.matrix);
  assert.ok(Math.abs(origin.y - 1.85) < 1e-6);
  assert.ok(Math.abs(origin.z + 5) < 1e-6);
  const direction = new Vector3(0, 0, 1).transformDirection(lighting.matrix);
  assert.ok(Math.abs(direction.y + 1) < 1e-6);
  lighting.add(0, 1, 1, 1, 1000);
  lighting.commit();
  assert.deepEqual(Array.from(lighting.data), [4, 4, 4, 0]);
  let disposed = false;
  lighting.texture.addEventListener("dispose", () => {
    disposed = true;
  });
  lighting.dispose();
  assert.equal(disposed, true);
});
