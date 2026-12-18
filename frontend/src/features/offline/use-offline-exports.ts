import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { backendUrl, createHttpClient, unwrap } from "@/api/client";

const queryKey = ["offline-node-exports"];

export function useOfflineExports() {
  const backend = useBackend();
  const cache = useQueryClient();
  const revision = useSyncExternalStore(
    useCallback((listener) => backend.subscribe("templates", listener), [backend]),
    () => backend.templateRevision,
    () => 0,
  );
  useEffect(() => {
    void cache.invalidateQueries({ queryKey });
  }, [cache, revision]);
  return useQuery({
    queryKey,
    queryFn: () => unwrap(createHttpClient(backendUrl(), "offline-exports").GET("/api/v1/offline/exports")),
  });
}
