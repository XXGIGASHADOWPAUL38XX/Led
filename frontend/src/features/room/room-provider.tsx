import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { useBackend } from "@/api/backend-context";
import { useGraph } from "@/api/hooks";
import { WorkspaceRoomRuntime } from "@/api/room-runtime";
import type { ShowRoom } from "@/api/sequencer";
import { roomSceneElements } from "./element-registry";
import { BeamPreviewContext, type BeamPreview } from "./beam-preview-context";
import { RoomContext, RoomEditorContext } from "./room-context";
import { RoomRuntimeContext } from "./room-runtime";
import { roomCatalogKey, useRoomCatalog } from "./use-room-catalog";

export function RoomProvider({ roomId, children }: { roomId: string; children: ReactNode }) {
  const backend = useBackend();
  const graph = useGraph();
  const activeRoomId = graph?.roomId;
  const catalog = useRoomCatalog();
  const cache = useQueryClient();
  const room = catalog.data?.find((room) => room.id === roomId);
  const elements = useMemo(() => roomSceneElements(room), [room]);
  const previewByFixture = useMemo(() => {
    const settings = new Map<string, boolean>();
    for (const group of room?.fixtureGroups ?? []) {
      const enabled = group.previewLighting ?? room?.previewLighting ?? false;
      for (const id of group.fixtureIds) settings.set(id, enabled);
    }
    return settings;
  }, [room]);
  const previewLighting = useMemo(() => {
    const wiredInputs = new Map<string, Set<string>>();
    if (activeRoomId === roomId) {
      for (const node of graph?.nodes ?? []) {
        if (node.managedBy !== roomId) continue;
        const driven = new Set(node.elements.filter((element) => element.disabled).map((element) => element.name));
        wiredInputs.set(
          node.id,
          new Set(
            node.ports.filter((port) => port.direction === "in" && driven.has(port.name)).map((port) => port.name),
          ),
        );
      }
    }
    return (fixtureId: string, input: string) =>
      (previewByFixture.get(fixtureId) ?? room?.previewLighting ?? false) && !wiredInputs.get(fixtureId)?.has(input);
  }, [activeRoomId, graph?.nodes, previewByFixture, room?.previewLighting, roomId]);
  const [preview, setPreview] = useState<BeamPreview | null>(null);
  const runtime = useMemo(
    () => new WorkspaceRoomRuntime(backend, activeRoomId === roomId),
    [backend, activeRoomId, roomId],
  );
  const mutation = useMutation({
    scope: { id: `room:${roomId}` },
    mutationFn: (edit: (room: ShowRoom) => ShowRoom) => {
      const current = cache.getQueryData<ShowRoom[]>(roomCatalogKey)?.find((room) => room.id === roomId);
      if (!current) throw Error("Load a room before editing it.");
      return backend.assets.putRoom(edit(current));
    },
    onSuccess: (updated) => {
      cache.setQueryData<ShowRoom[]>(roomCatalogKey, (rooms) =>
        rooms?.map((room) => (room.id === roomId ? (updated as ShowRoom) : room)),
      );
    },
  });
  return (
    <RoomRuntimeContext value={runtime}>
      <RoomContext value={{ elements, previewLighting }}>
        <RoomEditorContext value={{ room, saving: mutation.isPending, save: mutation.mutateAsync }}>
          <BeamPreviewContext value={{ preview, setPreview }}>{children}</BeamPreviewContext>
          {mutation.error && (
            <p role="alert" className="text-destructive">
              {mutation.error.message}
            </p>
          )}
        </RoomEditorContext>
      </RoomContext>
    </RoomRuntimeContext>
  );
}
