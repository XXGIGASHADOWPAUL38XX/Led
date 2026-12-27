import { playlistApi, type PlaylistSelection } from "./playlists.ts";
import type { components } from "./schema";
import type { createHttpClient } from "./client.ts";
import { unwrap } from "./client.ts";
import type { BackendConnection, ConnectionStatus } from "./connection.ts";
import type { ArrayValue, Endpoint, Message } from "./protocol.ts";

export type ShowProject = components["schemas"]["ShowProject-Output"];
export type PlayerInstance = components["schemas"]["ShowSource-Output"];
export type ShowTrack = components["schemas"]["ShowTrack-Output"];
export type TrackTiming = components["schemas"]["TrackTiming"];
export type ShowRoom = components["schemas"]["ShowRoom-Output"];
export type ShowFixture = ShowRoom["fixtures"][number];
export type ShowTemplate = components["schemas"]["ShowTemplate-Output"];
export type TemplateClip = components["schemas"]["TemplateClip-Output"];
export type ShowSnapshot = components["schemas"]["ShowSnapshot"];
export type ShowTransport = components["schemas"]["ShowTransport"];
export type ShowFrame = components["schemas"]["ShowFrame"];
export type ShowRoomStatus = components["schemas"]["ShowRoomStatus"];
export type PlaylistAnalysisProgress = components["schemas"]["PlaylistAnalysisProgress"];

// openapi-fetch widens fixed-length position tuples; the backend validates the generated contract.
const showResponse = async (request: Promise<{ data?: unknown; error?: unknown; response: Response }>) =>
  (await unwrap(request)) as ShowSnapshot;
type Listener = () => void;
const key = (...parts: string[]) => JSON.stringify(parts);
export const initialShowStatus = { busy: false, error: "" };
export const initialRoomStatus: ShowRoomStatus = { roomId: "", activeClipId: null, error: "" };

/** Shares the backend connection; project revisions and streamed room output have separate selectors. */
export class SequencerStore {
  roomId = "default";
  playerId: string | null = null;
  private generation = 0;
  private session = 0;
  snapshot: ShowSnapshot | null = null;
  transport: ShowTransport | null = null;
  playlistAnalysis: PlaylistAnalysisProgress | null = null;
  receivedAt = 0;
  readyTrackIds: readonly string[] = [];
  status = initialShowStatus;
  private listeners = new Map<string, Set<Listener>>();
  private arrays = new Map<string, ArrayValue>();
  private rooms = new Map<string, ShowRoomStatus>();
  private roomUsers = new Map<string, number>();
  private viewers = 0;
  private connected = false;
  private scheduled = false;
  private mirror: string | null = null;
  private firstSnapshot = true;
  private refreshing: Promise<void> | null = null;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly connection: BackendConnection;

  constructor(http: ReturnType<typeof createHttpClient>, connection: BackendConnection) {
    this.http = http;
    this.connection = connection;
  }
  async activateRoom(roomId: string, playerId: string | null = null) {
    if (roomId !== this.roomId || playerId !== this.playerId) {
      this.roomId = roomId;
      this.playerId = playerId;
      this.generation++;
      this.snapshot = null;
      this.transport = null;
      this.playlistAnalysis = null;
      this.arrays.clear();
      this.rooms.clear();
      this.readyTrackIds = [];
      this.refreshing = null;
      this.firstSnapshot = true;
      this.mirror = null;
      this.status = initialShowStatus;
      for (const name of ["project", "transport", "playlist-analysis", "ready", "status"]) this.emit(name);
      this.syncWatch();
    }
    await this.refresh();
  }
  private scope() {
    return { query: { roomId: this.roomId, playerId: this.playerId ?? undefined } };
  }
  async trackTiming(roomId: string, trackId: string, signal?: AbortSignal) {
    return (await unwrap(
      this.http.GET("/api/v1/sequencer/tracks/{trackId}/timing", {
        params: { path: { trackId }, query: { roomId } },
        signal,
      }),
    )) as TrackTiming | null;
  }
  subscribe(name: string, listener: Listener) {
    const set = this.listeners.get(name) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(name, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(name);
    };
  }
  private emit(name: string) {
    this.listeners.get(name)?.forEach((listener) => listener());
  }
  private setStatus(changes: Partial<typeof initialShowStatus>) {
    this.status = { ...this.status, ...changes };
    this.emit("status");
  }
  connectionChanged(status: ConnectionStatus) {
    this.connected = status === "connected";
    if (!this.connected) {
      this.session++;
      this.mirror = null;
      this.firstSnapshot = true;
    }
    this.syncWatch();
  }
  listen() {
    this.viewers++;
    this.syncWatch();
    return () => {
      this.viewers--;
      this.syncWatch();
    };
  }
  private syncWatch() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.connected || (!this.viewers && this.mirror === null)) return;
      const body: components["schemas"]["ShowWatch"] = {
        roomId: this.roomId,
        playerId: this.playerId,
        enabled: this.viewers > 0,
        roomIds: [...this.roomUsers.keys()].sort(),
      };
      const token = JSON.stringify(body);
      if (token === this.mirror) return;
      this.mirror = token;
      const generation = this.generation,
        session = this.session;
      void this.connection.request("show.watch", body).catch((error: Error) => {
        if (this.mirror === token && generation === this.generation && session === this.session) {
          this.mirror = null;
          this.setStatus({ error: error.message });
        }
      });
    });
  }
  receiveSnapshot(snapshot: ShowSnapshot) {
    if (snapshot.roomId !== this.roomId || (snapshot.playerId ?? null) !== this.playerId) return;
    if (!this.firstSnapshot && this.snapshot && snapshot.revision < this.snapshot.revision) return;
    if (this.firstSnapshot || !this.snapshot || snapshot.revision !== this.snapshot.revision) {
      this.snapshot = snapshot;
      const oldKeys = [...this.arrays.keys()];
      this.arrays.clear();
      for (const name of oldKeys) this.emit(`array:${name}`);
      this.emit("project");
    }
    if (this.firstSnapshot) this.transport = null;
    this.firstSnapshot = false;
    if (!this.receiveTransport(snapshot.transport)) return;
    snapshot.rooms.forEach((room) => this.receiveRoom(room));
    this.syncWatch();
  }
  private receiveTransport(transport: ShowTransport) {
    if (
      this.transport &&
      (transport.epoch < this.transport.epoch || transport.sampledAtMs < this.transport.sampledAtMs)
    )
      return false;
    if (this.transport && transport.epoch !== this.transport.epoch) {
      const names = [...this.arrays.keys()];
      this.arrays.clear();
      names.forEach((name) => this.emit(`array:${name}`));
    }
    if (
      this.readyTrackIds.length !== transport.readyTrackIds.length ||
      this.readyTrackIds.some((id, index) => id !== transport.readyTrackIds[index])
    ) {
      this.readyTrackIds = transport.readyTrackIds;
      this.emit("ready");
    }
    this.transport = transport;
    const analysis = transport.playlistAnalysis ?? null;
    if (this.playlistAnalysis?.id !== analysis?.id || this.playlistAnalysis?.revision !== analysis?.revision) {
      this.playlistAnalysis = analysis;
      this.emit("playlist-analysis");
    }
    this.receivedAt = performance.now();
    this.emit("transport");
    return true;
  }
  private receiveRoom(room: ShowRoomStatus) {
    const old = this.rooms.get(room.roomId);
    if (old?.activeClipId === room.activeClipId && old?.error === room.error) return;
    this.rooms.set(room.roomId, { roomId: room.roomId, activeClipId: room.activeClipId, error: room.error });
    this.emit(`room:${room.roomId}`);
  }
  receiveFrame(frame: ShowFrame) {
    if (frame.roomId !== this.roomId || (frame.playerId ?? null) !== this.playerId) return;
    if (!this.snapshot || frame.revision !== this.snapshot.revision) {
      void this.refresh();
      return;
    }
    if (!this.receiveTransport(frame.transport)) return;
    for (const room of frame.rooms) {
      this.receiveRoom(room);
      for (const value of room.values)
        for (const [element, signal] of Object.entries(value.signals)) {
          const name = key(room.roomId, value.fixtureId, element);
          this.arrays.set(name, signal as ArrayValue);
          this.emit(`array:${name}`);
        }
    }
  }
  roomStatus(roomId: string) {
    return this.rooms.get(roomId) ?? initialRoomStatus;
  }
  array(roomId: string, fixtureId: string, element: string) {
    return this.arrays.get(key(roomId, fixtureId, element)) ?? null;
  }
  watchArray(roomId: string, fixtureId: string, element: string, listener: Listener) {
    const off = this.subscribe(`array:${key(roomId, fixtureId, element)}`, listener);
    this.roomUsers.set(roomId, (this.roomUsers.get(roomId) ?? 0) + 1);
    this.syncWatch();
    return () => {
      off();
      const count = this.roomUsers.get(roomId)! - 1;
      if (count) this.roomUsers.set(roomId, count);
      else this.roomUsers.delete(roomId);
      this.syncWatch();
    };
  }
  position() {
    const transport = this.transport;
    return transport
      ? Math.min(
          transport.durationMs,
          transport.positionMs + (transport.playing ? performance.now() - this.receivedAt : 0),
        )
      : 0;
  }
  refresh() {
    if (!this.refreshing) {
      const generation = this.generation;
      const request = showResponse(this.http.GET("/api/v1/sequencer", { params: this.scope() }))
        .then((value) => {
          if (generation === this.generation) this.receiveSnapshot(value);
        })
        .catch((error: Error) => {
          if (generation === this.generation) this.setStatus({ error: error.message });
        })
        .finally(() => {
          if (this.refreshing === request) this.refreshing = null;
        });
      this.refreshing = request;
    }
    return this.refreshing;
  }
  private async run(request: () => Promise<ShowSnapshot>) {
    if (this.status.busy) return false;
    const generation = this.generation;
    this.setStatus({ busy: true, error: "" });
    try {
      const snapshot = await request();
      if (generation !== this.generation) return false;
      this.receiveSnapshot(snapshot);
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      this.setStatus({ error: error instanceof Error ? error.message : "Show operation failed" });
      await this.refresh();
      return false;
    } finally {
      if (generation === this.generation) this.setStatus({ busy: false });
    }
  }
  save(project: ShowProject, resetTransport = false) {
    return this.run(() =>
      showResponse(
        this.http.PUT("/api/v1/sequencer", {
          params: this.scope(),
          body: { project, baseRevision: this.snapshot!.revision, resetTransport },
        }),
      ),
    );
  }
  control(
    action: components["schemas"]["ShowControl"]["action"],
    options: { positionMs?: number; volume?: number; monitor?: Endpoint } = {},
  ) {
    return this.run(() =>
      showResponse(
        this.http.POST("/api/v1/sequencer/transport", { params: this.scope(), body: { action, ...options } }),
      ),
    );
  }
  monitorOffline(trackId: string, monitor: Endpoint | null, analysisId?: string) {
    return this.run(() =>
      showResponse(
        this.http.POST("/api/v1/offline/monitor", { body: { roomId: this.roomId, trackId, monitor, analysisId } }),
      ),
    );
  }
  listPlaylists() {
    return playlistApi(this.http, this.playerId ?? undefined).list();
  }
  selectPlaylist(selection: PlaylistSelection) {
    return this.run(() =>
      showResponse(
        playlistApi(this.http, this.playerId ?? undefined).select(this.roomId, this.snapshot!.revision, selection),
      ),
    );
  }
  previewSoundCloud(url: string, kind: "track" | "playlist") {
    return playlistApi(this.http, this.playerId ?? undefined).preview(url, kind);
  }
  importSoundCloud(previewId: string, trackIds: string[]) {
    return this.run(() =>
      showResponse(
        playlistApi(this.http, this.playerId ?? undefined).import(
          this.roomId,
          this.snapshot!.revision,
          previewId,
          trackIds,
        ),
      ),
    );
  }
  removePlaylist(playlistRevision: number) {
    return this.run(() =>
      showResponse(
        playlistApi(this.http, this.playerId ?? undefined).remove(
          this.roomId,
          this.snapshot!.revision,
          playlistRevision,
        ),
      ),
    );
  }
  addPlaylistTrack(file: File) {
    return this.run(() =>
      showResponse(playlistApi(this.http, this.playerId ?? undefined).add(this.roomId, this.snapshot!.revision, file)),
    );
  }
  orderPlaylist(itemIds: string[]) {
    return this.run(() =>
      showResponse(
        playlistApi(this.http, this.playerId ?? undefined).order(this.roomId, this.snapshot!.revision, itemIds),
      ),
    );
  }
  configurePlayer(source: PlayerInstance) {
    return this.run(() =>
      showResponse(
        this.http.PUT("/api/v1/sequencer/player", {
          params: this.scope(),
          body: { source, baseRevision: this.snapshot!.revision },
        }),
      ),
    );
  }
  importPlaylist(playerNodeId: string) {
    return this.run(() =>
      showResponse(
        this.http.POST("/api/v1/sequencer/playlist", {
          params: this.scope(),
          body: { playerNodeId, baseRevision: this.snapshot!.revision },
        }),
      ),
    );
  }
  preparePlaylist() {
    return this.run(() =>
      showResponse(this.http.POST("/api/v1/sequencer/playlist/analysis", { params: this.scope() })),
    );
  }
  async prepareLibraryTemplate(
    templateId: string,
    roomId: string,
  ): Promise<components["schemas"]["PreparedTemplate"] | null> {
    if (this.status.busy || !this.snapshot) return null;
    const revision = this.snapshot.revision,
      generation = this.generation;
    this.setStatus({ busy: true, error: "" });
    try {
      const asset = await unwrap(
        this.http.GET("/api/v1/sequencer/templates/{templateId}", {
          params: { path: { templateId }, query: { roomId, playerId: this.playerId ?? undefined } },
        }),
      );
      if (generation !== this.generation) return null;
      if (this.snapshot!.revision !== revision) throw Error("The show changed. Drop the template again.");
      return asset as components["schemas"]["PreparedTemplate"];
    } catch (error) {
      if (generation === this.generation)
        this.setStatus({ error: error instanceof Error ? error.message : "Could not load template" });
      return null;
    } finally {
      if (generation === this.generation) this.setStatus({ busy: false });
    }
  }
  undo() {
    return this.run(() =>
      showResponse(
        this.http.POST("/api/v1/sequencer/undo", {
          params: this.scope(),
          body: { baseRevision: this.snapshot!.revision },
        }),
      ),
    );
  }
  receive(message: Message) {
    this.receiveSnapshot(message.payload as ShowSnapshot);
  }
}
