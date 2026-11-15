import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { useBackendStatus } from "@/api/hooks";

export function useTemplateLibrary(enabled = true) {
  const backend = useBackend();
  const status = useBackendStatus();
  const cache = useQueryClient();
  const revision = useSyncExternalStore(
    useCallback((listener) => backend.subscribe("templates", listener), [backend]),
    () => backend.templateRevision,
    () => 0,
  );
  useEffect(() => {
    void cache.invalidateQueries({ queryKey: ["templates"] });
  }, [cache, revision]);
  return useQuery({
    queryKey: ["templates"],
    queryFn: () => backend.templates.list(),
    enabled: enabled && status.connection === "connected",
    staleTime: Infinity,
  });
}
