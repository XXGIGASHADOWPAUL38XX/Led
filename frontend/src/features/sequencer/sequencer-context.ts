import { createContext, useCallback, useEffect, useSyncExternalStore } from "react";
import { useRequiredContext } from "@/lib/react/use-required-context";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus } from "@/api/hooks";
import { initialShowStatus, initialRoomStatus, type ShowTemplate } from "@/api/sequencer";

type ClipTarget = {
  clipId: string | null;
  occurrenceId: string;
  roomId?: string;
  template?: ShowTemplate;
  sourceRoomId?: string | null;
  startMs?: number;
  endMs?: number;
};

export type EditorState = {
  roomId: string;
  selectRoom: (id: string) => void;
  clipId: string | null;
  selectClip: (id: string | null) => void;
  editing: ClipTarget | null;
  editClip: (target: ClipTarget | null) => void;
  zoom: number;
  setZoom: (zoom: number) => void;
};
export const SequencerContext = createContext<EditorState | null>(null);
export const useSequencerEditor = () => useRequiredContext(SequencerContext, "useSequencerEditor");
export const useSequencer = () => useBackend().sequencer;
export function useRoomPlayback(roomId: string, playerId: string | null = null) {
  const store = useSequencer();
  useEffect(() => {
    const off = store.listen();
    void store.activateRoom(roomId, playerId);
    return off;
  }, [store, roomId, playerId]);
  return store;
}
export function useShowProject() {
  const store = useSequencer();
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe("project", listener), [store]),
    () => store.snapshot?.project ?? null,
    () => null,
  );
}
export function useShowStatus() {
  const store = useSequencer(),
    backend = useBackendStatus(),
    project = useShowProject();
  const status = useSyncExternalStore(
    useCallback((listener) => store.subscribe("status", listener), [store]),
    () => store.status,
    () => initialShowStatus,
  );
  return { ...status, disabled: status.busy || backend.connection !== "connected" || project === null };
}
export function useReadyTracks() {
  const store = useSequencer();
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe("ready", listener), [store]),
    () => store.readyTrackIds,
    () => store.readyTrackIds,
  );
}
export function useOfflineTimingRevision(trackId: string) {
  const store = useSequencer();
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe("transport", listener), [store]),
    () => store.transport?.offlineTracks?.[trackId]?.timingRevision ?? 0,
    () => 0,
  );
}
export function usePlaylistAnalysis() {
  const store = useSequencer();
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe("playlist-analysis", listener), [store]),
    () => store.playlistAnalysis,
    () => null,
  );
}
export function useShowTransport() {
  const store = useSequencer();
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe("transport", listener), [store]),
    () => store.transport,
    () => null,
  );
}
export function useShowRoomStatus(roomId: string) {
  const store = useSequencer();
  return useSyncExternalStore(
    useCallback((listener) => store.subscribe(`room:${roomId}`, listener), [store, roomId]),
    () => store.roomStatus(roomId),
    () => initialRoomStatus,
  );
}
