import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { backendUrl, createHttpClient, unwrap } from "@/api/client";
import { authenticatedFetch } from "@/api/supabase";

const queryKey = ["offline-node-exports"];

export function useOfflineExports(enabled = true) {
  const backend = useBackend();
  const cache = useQueryClient();
  const revision = useSyncExternalStore(
    useCallback((listener) => backend.subscribe("templates", listener), [backend]),
    () => backend.templateRevision,
    () => 0,
  );
  useEffect(() => {
    if (enabled) void cache.invalidateQueries({ queryKey });
  }, [cache, enabled, revision]);
  return useQuery({
    queryKey,
    enabled,
    queryFn: () =>
      unwrap(createHttpClient(backendUrl(), "offline-exports", authenticatedFetch).GET("/api/v1/offline/exports")),
  });
}
