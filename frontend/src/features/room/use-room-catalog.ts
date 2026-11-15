import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus } from "@/api/hooks";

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
    void cache.invalidateQueries({ queryKey: ["room-definitions"] });
  }, [cache, revision]);
  return useQuery({
    queryKey: ["room-definitions"],
    queryFn: backend.assets.roomDefinitions,
    enabled: status.connection === "connected",
  });
}
