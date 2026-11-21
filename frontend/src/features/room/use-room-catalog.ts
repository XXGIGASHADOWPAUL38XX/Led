import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus } from "@/api/hooks";

export const roomCatalogKey = ["room-definitions"] as const;

export function useRoomCatalog() {
  const backend = useBackend(),
    status = useBackendStatus(),
    cache = useQueryClient();
  const revision = useSyncExternalStore(
    useCallback((listener) => backend.subscribe("templates", listener), [backend]),
    () => backend.templateRevision,
    () => 0,
  );
  useEffect(() => {
    void cache.invalidateQueries({ queryKey: roomCatalogKey });
  }, [cache, revision]);
  return useQuery({
    queryKey: roomCatalogKey,
    queryFn: backend.assets.roomDefinitions,
    enabled: status.connection === "connected",
  });
}
