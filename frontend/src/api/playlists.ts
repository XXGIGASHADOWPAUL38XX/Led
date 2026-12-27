import { unwrap, type createHttpClient } from "./client.ts";
import type { components } from "./schema";

type Client = ReturnType<typeof createHttpClient>;
export type PlaylistSummary = components["schemas"]["PlaylistSummary"];
export type PlaylistSelection = Omit<components["schemas"]["PlaylistSelection"], "baseRevision">;

export function playlistApi(http: Client, playerId?: string) {
  return {
    list: () => unwrap(http.GET("/api/v1/playlists")),
    select: (roomId: string, baseRevision: number, selection: PlaylistSelection) =>
      http.POST("/api/v1/playlists/select", {
        params: { query: { roomId, playerId } },
        body: { ...selection, baseRevision },
      }),
    order: (roomId: string, baseRevision: number, itemIds: string[]) =>
      http.PUT("/api/v1/playlists/order", {
        params: { query: { roomId, playerId } },
        body: { itemIds, baseRevision },
      }),
    preview: (url: string, kind: components["schemas"]["SoundCloudLink"]["kind"]) =>
      unwrap(http.POST("/api/v1/playlists/soundcloud/preview", { body: { url, kind } })),
    import: (roomId: string, baseRevision: number, previewId: string, trackIds: string[]) =>
      http.POST("/api/v1/playlists/soundcloud/import", {
        params: { query: { roomId, playerId } },
        body: { baseRevision, previewId, trackIds },
      }),
    remove: (roomId: string, baseRevision: number, playlistRevision: number) =>
      http.POST("/api/v1/playlists/remove", {
        params: { query: { roomId, playerId } },
        body: { baseRevision, playlistRevision },
      }),
    add: (roomId: string, baseRevision: number, file: File) =>
      http.PUT("/api/v1/playlists/tracks", {
        params: { query: { roomId, playerId, baseRevision, filename: file.name } },
        headers: { "Content-Type": "application/octet-stream" },
        body: "",
        bodySerializer: () => file,
      }),
  };
}
