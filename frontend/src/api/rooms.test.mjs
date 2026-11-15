import test from "node:test";
import assert from "node:assert/strict";
import { BackendStore } from "./store.ts";
import { encodeTemplate, decodeTemplate } from "./template.ts";
import { encodeMessage } from "./protocol.ts";

const graph = { nodes: [{ id: "lights", type: "LedsNode", position: [0, 0], parameters: {} }], connections: [] };
const element = { kind: "leds_band", nodeId: "lights", position: [0, 1.6, -5], angle: 90 };
const template = { version: 1, graph, ui: {}, rooms: { default: [element] } };
const snapshot = (store, graph) =>
  store.receive({ type: "graph.snapshot", revision: 1, payload: { graph, nodes: [] } });

test("room templates validate placement, references, and unique elements", () => {
  assert.deepEqual(decodeTemplate(encodeTemplate(template)), template);
  for (const invalid of [
    { ...element, angle: NaN },
    { ...element, angle: "90" },
    { ...element, position: [0, 1] },
    { ...element, position: [0, Infinity, 0] },
    { ...element, nodeId: "missing" },
    { ...element, kind: "led_light" },
  ]) {
    const bytes = encodeMessage({ type: "template", payload: { ...template, rooms: { default: [invalid] } } });
    assert.throws(() => decodeTemplate(bytes), /room settings/);
  }
  assert.throws(() => encodeTemplate({ ...template, rooms: { default: [element, element] } }), /room settings/);
});

test("room settings save, install before graph notification, and reset for old templates", async () => {
  const store = new BackendStore("http://backend", async (request) => {
    if (request.method === "GET") return Response.json({ graph, revision: 1 });
    snapshot(store, graph);
    return Response.json({ revision: 1 });
  });
  snapshot(store, graph);
  store.setRoomElement("default", element);
  assert.deepEqual(decodeTemplate(await store.exportTemplate()).rooms, template.rooms);
  let seen;
  store.subscribe("epoch", () => {
    seen = store.rooms;
  });
  await store.importTemplate(encodeTemplate(template));
  assert.deepEqual(seen, template.rooms);
  await store.importTemplate(encodeTemplate({ version: 1, graph, ui: {} }));
  assert.equal(store.rooms.default[0].angle, 0);
  snapshot(store, { nodes: [], connections: [] });
  assert.deepEqual(store.rooms.default, []);
});

test("refused imports keep room edits and malformed room data never reaches the server", async () => {
  let requests = 0;
  const store = new BackendStore("http://backend", async () => {
    requests++;
    return Response.json({ detail: "Refused" }, { status: 422 });
  });
  snapshot(store, graph);
  store.setRoomElement("default", element);
  await assert.rejects(store.importTemplate(encodeTemplate(template)), /Refused/);
  assert.equal(store.rooms.default[0].angle, 90);
  const malformed = encodeMessage({
    type: "template",
    payload: { ...template, rooms: { default: [{ ...element, angle: Infinity }] } },
  });
  await assert.rejects(store.importTemplate(malformed), /room settings/);
  assert.equal(requests, 1);
});

test("completed generation resets placement and retains the new graph's default bands", () => {
  const store = new BackendStore();
  snapshot(store, graph);
  store.setRoomElement("default", element);
  store.receive({ type: "jev.update", revision: 1, payload: { status: "running", mode: "generate" } });
  store.receive({ type: "jev.update", revision: 1, payload: { status: "complete", mode: "generate" } });
  assert.equal(store.rooms.default[0].nodeId, "lights");
  assert.equal(store.rooms.default[0].angle, 0);
});
