import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { unwrap } from "@/api/client";
import type { components } from "@/api/schema";
import type { ShowRoom } from "@/api/sequencer";
import { roomCatalogKey } from "../use-room-catalog";

export type RigOperation = components["schemas"]["RigEdit"]["operations"][number];
type RigSnapshot = components["schemas"]["RigSnapshot"];
type RigPreview = components["schemas"]["RigPreview"];
// openapi-fetch widens bounded arrays in response types. The server validates the room.
function rigResponse<T>(request: Promise<{ data?: unknown; error?: unknown; response: Response }>) {
  return unwrap(request) as Promise<T>;
}

export function useRigEditor(roomId: string) {
  const { http } = useBackend();
  const cache = useQueryClient();
  const path = { roomId };
  const key = ["room-rig", roomId] as const;
  const [draft, setDraft] = useState<RigPreview>();
  const rig = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      rigResponse<RigSnapshot>(http.GET("/api/v1/rooms/{roomId}/rig", { params: { path }, signal })),
    retry: false,
  });
  const refresh = (result: RigSnapshot) => {
    cache.setQueryData(key, result);
    cache.setQueryData<ShowRoom[]>(roomCatalogKey, (rooms) =>
      rooms?.map((room) => (room.id === roomId ? result.room : room)),
    );
    setDraft(undefined);
  };
  const mutation = useMutation({
    scope: { id: `room:${roomId}` },
    mutationFn: async (
      action:
        { kind: "preview"; operations: RigOperation[] } | { kind: "import"; csv: string } | { kind: "apply" | "undo" },
    ) => {
      const current = cache.getQueryData<RigSnapshot>(key);
      if (!current) throw Error("Load the rig before editing.");
      if (action.kind === "preview") {
        const { revision } = current;
        const { operations } = action;
        setDraft(
          await rigResponse<RigPreview>(
            http.POST("/api/v1/rooms/{roomId}/rig/preview", {
              params: { path },
              body: { revision, operations },
            }),
          ),
        );
      } else if (action.kind === "import") {
        setDraft(
          await rigResponse<RigPreview>(
            http.POST("/api/v1/rooms/{roomId}/rig/patch-sheet", {
              params: { path },
              body: { csv: action.csv },
            }),
          ),
        );
      } else if (action.kind === "apply") {
        if (!draft) return;
        refresh(
          await rigResponse<RigSnapshot>(
            http.POST("/api/v1/rooms/{roomId}/rig/edits", {
              params: { path },
              body: { revision: draft.revision, operations: draft.operations },
            }),
          ),
        );
      } else {
        refresh(
          await rigResponse<RigSnapshot>(
            http.POST("/api/v1/rooms/{roomId}/rig/undo", {
              params: { path },
              body: { revision: current.revision },
            }),
          ),
        );
      }
    },
    onError: () => {
      void cache.invalidateQueries({ queryKey: key });
    },
  });
  const patchSheet = () => unwrap(http.GET("/api/v1/rooms/{roomId}/rig/patch-sheet", { params: { path } }));
  return { rig, draft, setDraft, mutation, patchSheet };
}
