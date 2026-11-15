import assert from "node:assert/strict";
import test from "node:test";
import { visitLedOutputs } from "./led-output.ts";
import { ledPosition } from "../elements/sub/led-light-element.ts";

const array = (shape, values) => ({ dtype: "<f4", shape, data: new Float32Array(values) });

test("LEDs form one centered horizontal band, including a single point", () => {
  assert.deepEqual(ledPosition(0, 1, 10), [0, 0, 0]);
  const positions = Array.from({ length: 180 }, (_, index) => ledPosition(index, 180, 10));
  assert.equal(positions.length, 180);
  assert.deepEqual(positions[0], [-5, 0, 0]);
  assert.deepEqual(positions.at(-1), [5, 0, 0]);
  for (let index = 0; index < positions.length; index++) {
    assert.ok(positions[index].every(Number.isFinite));
    assert.equal(positions[index][1], 0);
    assert.equal(positions[index][2], 0);
    if (index) assert.ok(positions[index][0] > positions[index - 1][0]);
  }
});

test("RGBA colors retain independent channels and alpha multiplies data brightness", () => {
  const output = [];
  visitLedOutputs(
    array([3], [1, 0.5, 1]),
    array([3, 4], [255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0]),
    3,
    (...values) => output.push(values),
  );
  assert.deepEqual(output, [
    [0, 1, 0, 0, 1],
    [1, 0, 1, 0, (0.5 * 128) / 255],
    [2, 0, 0, 1, 0],
  ]);
});

test("missing or previous-shape frames leave every replacement LED off", () => {
  for (const [data, brushes] of [
    [null, null],
    [array([2], [1, 1]), array([2, 4], new Array(8).fill(255))],
  ]) {
    const output = [];
    visitLedOutputs(data, brushes, 3, (...values) => output.push(values));
    assert.deepEqual(output, [
      [0, 0, 0, 0, 0],
      [1, 0, 0, 0, 0],
      [2, 0, 0, 0, 0],
    ]);
  }
});

test("nonfinite and out-of-range stream values never reach the renderer unchanged", () => {
  const output = [];
  visitLedOutputs(array([2], [NaN, -1]), array([2, 4], [300, -20, Infinity, 255, 0, 255, 0, NaN]), 2, (...values) =>
    output.push(values),
  );
  assert.deepEqual(output, [
    [0, 1, 0, 0, 0],
    [1, 0, 1, 0, 0],
  ]);
});
