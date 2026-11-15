import type { ArrayValue, NodeDescriptor } from "./protocol.ts";
import type { SequencerStore, ShowRoom } from "./sequencer.ts";
import type { BackendStore } from "./store.ts";
export type RoomRuntime = {
  node: (id: string) => NodeDescriptor | null;
  array: (nodeId: string, element: string) => ArrayValue | null;
  watchNode: (id: string, listener: () => void) => () => void;
  watchArray: (nodeId: string, element: string, listener: () => void) => () => void;
};

/** Fixture IDs stay stable as the backend switches template graphs behind this room. */
abstract class FixtureRoomRuntime implements RoomRuntime {
  private readonly descriptors = new Map<string, NodeDescriptor>();
  constructor(room: ShowRoom) {
    for (const fixture of room.fixtures)
      this.descriptors.set(fixture.id, {
        id: fixture.id,
        type: "LedsNode",
        elements: [
          { name: "number_points", label: "Points", kind: "number", value: fixture.numberPoints, disabled: true },
        ],
        ports: [
          { name: "data", direction: "in", shape: [fixture.numberPoints] },
          { name: "brushes", direction: "in", shape: [fixture.numberPoints, 4] },
        ],
      });
  }
  node(id: string) {
    return this.descriptors.get(id) ?? null;
  }
  abstract array(nodeId: string, element: string): ArrayValue | null;
  abstract watchArray(nodeId: string, element: string, listener: () => void): () => void;
  watchNode() {
    return () => {};
  }
}

export class SequencerRoomRuntime extends FixtureRoomRuntime {
  private readonly store: SequencerStore;
  private readonly roomId: string;
  constructor(store: SequencerStore, room: ShowRoom) {
    super(room);
    this.store = store;
    this.roomId = room.id;
  }
  array(nodeId: string, element: string) {
    return this.store.array(this.roomId, nodeId, element);
  }
  watchNode() {
    return () => {};
  }
  watchArray(nodeId: string, element: string, listener: () => void) {
    return this.store.watchArray(this.roomId, nodeId, element, listener);
  }
}

/** Physical fixtures remain visible when no matching workspace output is connected. */
export class WorkspaceRoomRuntime extends FixtureRoomRuntime {
  private readonly backend: BackendStore;
  constructor(backend: BackendStore, room: ShowRoom) {
    super(room);
    this.backend = backend;
  }
  array(nodeId: string, element: string) {
    return this.backend.array(nodeId, element);
  }
  watchArray(nodeId: string, element: string, listener: () => void) {
    return this.backend.node(nodeId) ? this.backend.watchArray(nodeId, element, listener) : () => {};
  }
}
