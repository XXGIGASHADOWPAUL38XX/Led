import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { useBackend } from "./backend-context";
import { initialStatus, initialGeneration, type BackendStore } from "./store";
import { emptyViewSettings } from "./template";
import { emptyRooms } from "./rooms";
import type { Snapshot } from "./protocol";

/** Read one store value and re-render only when its key is emitted. */
function useStoreValue<T>(key: string, read: (backend: BackendStore) => T, initial: T) {
  const backend = useBackend();
  return useSyncExternalStore(
    useCallback((listener) => backend.subscribe(key, listener), [backend, key]),
    () => read(backend),
    () => initial,
  );
}

export const useGeneration = () => useStoreValue("jev", (backend) => backend.generation, initialGeneration);
export const useGenerationPreview = () => useStoreValue("jev-preview", (backend) => backend.generationPreview, null);
export const useBackendStatus = () => useStoreValue("status", (backend) => backend.status, initialStatus);
export const GraphScope = createContext<Snapshot | null>(null);
export function useGraph() {
  const graph = useStoreValue("graph", (backend) => backend.snapshot, null);
  const scope = useContext(GraphScope);
  return scope ?? graph;
}
export const useRooms = () => useStoreValue("rooms", (backend) => backend.rooms, emptyRooms);
export const useBackendNode = (id: string) => useStoreValue(`node:${id}`, (backend) => backend.node(id), null);
export const usePlayer = (id: string) => useStoreValue(`player:${id}`, (backend) => backend.player(id), null);
export const useViewSettings = (nodeId: string, viewId: string) =>
  useStoreValue(
    `display:${JSON.stringify([nodeId, viewId])}`,
    (backend) => backend.viewSettings(nodeId, viewId),
    emptyViewSettings,
  );
export const useGraphEpoch = () => useStoreValue("epoch", (backend) => backend.graphEpoch, 0);

export function useArray(nodeId: string, element: string, enabled = true) {
  const backend = useBackend();
  return useSyncExternalStore(
    useCallback(
      (listener) => (enabled ? backend.watchArray(nodeId, element, listener) : () => {}),
      [backend, nodeId, element, enabled],
    ),
    () => (enabled ? backend.array(nodeId, element) : null),
    () => null,
  );
}

export function useNodeDocument() {
  const store = useBackend().nodeDocuments;
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe(listener), [store]),
    () => store.current,
    () => null,
  );
}
