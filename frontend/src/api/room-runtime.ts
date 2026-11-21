import type { ArrayValue } from "./protocol.ts";
import type { SequencerStore } from "./sequencer.ts";
import type { BackendStore } from "./store.ts";
export type RoomRuntime = {
  array: (nodeId: string, element: string) => ArrayValue | null;
  watchArray: (nodeId: string, element: string, listener: () => void) => () => void;
};

export class SequencerRoomRuntime implements RoomRuntime {
  private readonly store: SequencerStore;
  private readonly roomId: string;
  constructor(store: SequencerStore, roomId: string) {
    this.store = store;
    this.roomId = roomId;
  }
  array(nodeId: string, element: string) {
    return this.store.array(this.roomId, nodeId, element);
  }
  watchArray(nodeId: string, element: string, listener: () => void) {
    return this.store.watchArray(this.roomId, nodeId, element, listener);
  }
}

/** Physical fixtures remain visible when no matching workspace output is connected. */
export class WorkspaceRoomRuntime implements RoomRuntime {
  private readonly backend: BackendStore;
  private readonly live: boolean;
  constructor(backend: BackendStore, live: boolean) {
    this.backend = backend;
    this.live = live;
  }
  array(nodeId: string, element: string) {
    return this.live ? this.backend.array(nodeId, element) : null;
  }
  watchArray(nodeId: string, element: string, listener: () => void) {
    return this.live ? this.backend.watchArray(nodeId, element, listener) : () => {};
  }
}
