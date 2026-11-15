import test from "node:test";
import assert from "node:assert/strict";
import { roomElements } from "./room-state.ts";
import { LedsBandElement } from "./elements/main/leds-band-element.ts";
import { LedLightElement } from "./elements/sub/led-light-element.ts";
import { reconcileRooms } from "../../api/rooms.ts";
import { Euler, Vector3 } from "three";

const graph = (...ids) => ({ nodes: ids.map((id) => ({ id, type: "LedsNode" })), connections: [] });

test("reconciliation preserves placement through insertion, removal, and reordering", () => {
  const first = reconcileRooms({}, graph("a", "b"));
  first.default[1] = { ...first.default[1], angle: 45 };
  const next = reconcileRooms(first, graph("b", "c"));
  const [b, c] = roomElements(graph("b", "c"), next, "default");
  assert.deepEqual(b.serialize(), first.default[1]);
  assert.notDeepEqual(c.position, b.position);
  assert.equal(
    next.default.some((element) => element.nodeId === "a"),
    false,
  );
  assert.equal(reconcileRooms(next, graph("c", "b")), next);
  assert.deepEqual(roomElements(graph("b"), {}, "other"), []);
});

test("inclination tilts the emitters around the band's length while its LED positions stay horizontal", () => {
  const band = new LedsBandElement("lights", "default", [0, 1.6, -5]);
  const edited = band.withAngle(90);
  assert.equal(band.angle, 0);
  assert.deepEqual(edited.rotation, [Math.PI / 2, 0, 0]);
  const inclination = new Euler(...edited.rotation);
  assert.deepEqual(new Vector3(5, 0, 0).applyEuler(inclination).toArray(), [5, 0, 0]);
  const direction = new Vector3(0, 0, 1).applyEuler(inclination);
  assert.ok(Math.abs(direction.y + 1) < 1e-12);
  assert.ok(Math.abs(direction.z) < 1e-12);
  assert.equal(edited.nodeId, band.nodeId);
  assert.throws(() => band.withAngle(Infinity), /finite/);
  assert.ok(band.withAngle(Number.MAX_VALUE).rotation.every(Number.isFinite));
  const child = new LedLightElement(0, 180, 10);
  assert.deepEqual(child.position, [-5, 0, 0]);
  assert.ok(child.radius > 0);
  assert.equal("roomId" in child, false);
});
