import test from "node:test";
import assert from "node:assert/strict";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { LIGHT_ATLAS_SIZE, LIGHT_GRID_SIZE, LIGHT_TILE_SIZE, roomSurfaces, surfaceGeometry } from "./room-surfaces.ts";

test("lightmap coordinates match world geometry on every floor, wall, and stage surface", () => {
  roomSurfaces.forEach((surface, index) => {
    const geometry = surfaceGeometry(surface, index);
    const transform = new Matrix4().compose(
      new Vector3(...surface.position),
      new Quaternion().setFromEuler(new Euler(...surface.rotation)),
      new Vector3(1, 1, 1),
    );
    const positions = geometry.getAttribute("position"),
      uv = geometry.getAttribute("uv"),
      atlas = geometry.getAttribute("uv1");
    for (let vertex = 0; vertex < positions.count; vertex++) {
      const world = new Vector3().fromBufferAttribute(positions, vertex).applyMatrix4(transform);
      const baked = new Vector3(...surface.position)
        .addScaledVector(new Vector3(...surface.u), uv.getX(vertex) - 0.5)
        .addScaledVector(new Vector3(...surface.v), uv.getY(vertex) - 0.5);
      assert.ok(world.distanceTo(baked) < 1e-6, surface.id);
      const localU = atlas.getX(vertex) * LIGHT_ATLAS_SIZE - (index % LIGHT_GRID_SIZE) * LIGHT_TILE_SIZE;
      const localV = atlas.getY(vertex) * LIGHT_ATLAS_SIZE - Math.floor(index / LIGHT_GRID_SIZE) * LIGHT_TILE_SIZE;
      assert.ok(localU >= 0.4999 && localU <= LIGHT_TILE_SIZE - 0.4999);
      assert.ok(localV >= 0.4999 && localV <= LIGHT_TILE_SIZE - 0.4999);
    }
    geometry.dispose();
  });
});
