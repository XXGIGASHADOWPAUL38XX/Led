import test from "node:test";
import assert from "node:assert/strict";
import { Color, Vector3, Vector4 } from "three";
import { RoomLighting } from "./room-lighting.ts";
import { BandLighting } from "./band-lighting.ts";
import { BeamLighting } from "./beam-lighting.ts";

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
    passes: [],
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
    render(scene) {
      if (this.fail) throw Error("GPU failure");
      const { uniforms } = scene.children[0].material;
      this.passes.push(uniforms.beamPass ? (uniforms.beamPass.value ? "beams" : "bands") : "combine");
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
  assert.equal(gl.draws, 2);
  lighting.render(gl);
  assert.equal(gl.draws, 2);
  band.add(50, 1, 0, 0, 1);
  band.commit();
  lighting.render(gl);
  assert.equal(gl.draws, 4);
  band.add(50, 1, 0, 0, 1);
  band.commit();
  lighting.render(gl);
  assert.equal(gl.draws, 4);
  band.matrix.makeRotationX(Math.PI / 2);
  lighting.render(gl);
  assert.equal(gl.draws, 6);
  unregister();
  lighting.render(gl);
  assert.equal(gl.draws, 7);
  assert.equal(gl.clears, 5);
  band.dispose();
  lighting.dispose();
});

test("moving beams and streaming LED bands rebuild only their own lightmap", () => {
  const lighting = new RoomLighting();
  const band = new BandLighting(180, 10);
  const beam = new BeamLighting();
  const origin = new Vector3(0, 5, 0);
  const aim = new Vector3(0, -1, 0);
  const energy = new Color(1, 1, 1);
  const gl = renderer();
  lighting.register(band);
  const unregisterBeam = lighting.registerBeam(beam);
  beam.set(origin, aim, energy, 10, 0.3, 0.7);
  lighting.render(gl);
  assert.deepEqual(gl.passes.splice(0), ["bands", "beams", "combine"]);

  beam.set(origin, aim, energy.setScalar(0.5), 10, 0.3, 0.7);
  lighting.render(gl);
  assert.deepEqual(gl.passes.splice(0), ["beams", "combine"]);

  band.add(10, 1, 0, 0, 0.5);
  band.commit();
  lighting.render(gl);
  assert.deepEqual(gl.passes.splice(0), ["bands", "combine"]);

  const clears = gl.clears;
  unregisterBeam();
  lighting.render(gl);
  assert.equal(gl.clears, clears + 1);
  assert.deepEqual(gl.passes, ["combine"]);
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
