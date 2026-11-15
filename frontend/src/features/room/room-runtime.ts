import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { useBackend } from "@/api/backend-context";
import type { RoomRuntime } from "@/api/room-runtime";

export const RoomRuntimeContext = createContext<RoomRuntime | null>(null);
export function useRoomBackend() {
  const backend = useBackend();
  const runtime = useContext(RoomRuntimeContext);
  return runtime ?? backend;
}
export function useRoomNode(id: string) {
  const backend = useBackend();
  const runtime = useContext(RoomRuntimeContext);
  return useSyncExternalStore(
    useCallback(
      (listener) => (runtime ? runtime.watchNode(id, listener) : backend.subscribe(`node:${id}`, listener)),
      [backend, runtime, id],
    ),
    () => (runtime ? runtime.node(id) : backend.node(id)),
    () => null,
  );
}
