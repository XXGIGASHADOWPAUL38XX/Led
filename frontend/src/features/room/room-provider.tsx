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
  const activeRoomId = useGraph()?.roomId;
  const catalog = useRoomCatalog();
  const cache = useQueryClient();
  const room = catalog.data?.find((room) => room.id === roomId);
  const elements = useMemo(() => roomSceneElements(room), [room]);
  const [lighting, setPreviewLighting] = useState<boolean | null>(null);
  const previewLighting = lighting ?? room?.previewLighting ?? false;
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
        <RoomEditorContext value={{ room, setPreviewLighting, saving: mutation.isPending, save: mutation.mutateAsync }}>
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
