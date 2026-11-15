import test from "node:test";
import assert from "node:assert/strict";
import { Color, Vector4 } from "three";
import { RoomLighting } from "./room-lighting.ts";
import { BandLighting } from "./band-lighting.ts";

function renderer() {
  return {
    target: null,
    autoClear: true,
    alpha: 0.5,
    color: new Color("#123456"),
    viewport: new Vector4(1, 2, 800, 600),
    scissor: new Vector4(3, 4, 500, 400),
    scissorTest: true,
    draws: 0,
    clears: 0,
    fail: false,
    getRenderTarget() {
      return this.target;
    },
    setRenderTarget(value) {
      this.target = value;
    },
    getClearAlpha() {
      return this.alpha;
    },
    getClearColor(color) {
      return color.copy(this.color);
    },
    setClearColor(color, alpha) {
      this.color.set(color);
      this.alpha = alpha;
    },
    getViewport(value) {
      return value.copy(this.viewport);
    },
    setViewport(value) {
      this.viewport.copy(value);
    },
    getScissor(value) {
      return value.copy(this.scissor);
    },
    setScissor(value) {
      this.scissor.copy(value);
    },
    getScissorTest() {
      return this.scissorTest;
    },
    setScissorTest(value) {
      this.scissorTest = value;
    },
    clear() {
      this.clears++;
    },
    render() {
      if (this.fail) throw Error("GPU failure");
      this.draws++;
    },
  };
}

test("lightmap bakes follow output and placement changes; deleting the final band clears stale illumination", () => {
  const lighting = new RoomLighting(),
    band = new BandLighting(180, 10),
    gl = renderer();
  const unregister = lighting.register(band);
  lighting.render(gl);
  assert.equal(gl.draws, 1);
  lighting.render(gl);
  assert.equal(gl.draws, 1);
  band.add(50, 1, 0, 0, 1);
  band.commit();
  lighting.render(gl);
  assert.equal(gl.draws, 2);
  band.add(50, 1, 0, 0, 1);
  band.commit();
  lighting.render(gl);
  assert.equal(gl.draws, 2);
  band.matrix.makeRotationX(Math.PI / 2);
  lighting.render(gl);
  assert.equal(gl.draws, 3);
  unregister();
  lighting.render(gl);
  assert.equal(gl.draws, 3);
  assert.equal(gl.clears, 4);
  band.dispose();
  lighting.dispose();
});

test("offscreen baking restores renderer state even when drawing fails and releases atlas resources", () => {
  const lighting = new RoomLighting(),
    band = new BandLighting(1, 10),
    gl = renderer();
  lighting.register(band);
  gl.fail = true;
  assert.throws(() => lighting.render(gl), /GPU failure/);
  assert.equal(gl.target, null);
  assert.equal(gl.autoClear, true);
  assert.equal(gl.alpha, 0.5);
  assert.equal(gl.color.getHexString(), "123456");
  assert.equal(gl.scissorTest, true);
  assert.deepEqual(gl.viewport.toArray(), [1, 2, 800, 600]);
  assert.deepEqual(gl.scissor.toArray(), [3, 4, 500, 400]);
  let disposed = false;
  lighting.target.addEventListener("dispose", () => {
    disposed = true;
  });
  band.dispose();
  lighting.dispose();
  assert.equal(disposed, true);
});
