import { useQuery } from "@tanstack/react-query";
import { useBackend } from "@/api/backend-context";
import { unwrap } from "@/api/client";

export function useFixtureCatalog(enabled = true) {
  const { http } = useBackend();
  return useQuery({
    queryKey: ["fixture-catalog"],
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: ({ signal }) => unwrap(http.GET("/api/v1/fixtures/catalog", { signal })),
  });
}
