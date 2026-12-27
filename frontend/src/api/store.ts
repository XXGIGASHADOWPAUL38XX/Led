import { NodeDocumentStore } from "./node-document.ts";
import { createHttpClient, refusal, unwrap } from "./client.ts";
import { BackendConnection, type ConnectionStatus } from "./connection.ts";
import { parseTransformStepPort } from "./transform-step-port.ts";
import { SequencerStore, type ShowFrame } from "./sequencer.ts";
import { emptyRooms, reconcileRooms, validRooms, type RoomsState, type RoomElementData } from "./rooms.ts";
import type {
  Message,
  Snapshot,
  NodeDescriptor,
  Endpoint,
  ArrayValue,
  PlayerState,
  Graph,
  GenerationPreview,
  GenerationState,
  GraphNode,
  Connection,
  GraphPatch,
  SubgraphDefinition,
  SubgraphEdit,
} from "./protocol.ts";
import {
  encodeTemplate,
  decodeTemplate,
  emptyViewSettings,
  templateSaveBody,
  type DisplayState,
  type ViewSettings,
  type Template,
  type TemplateMetadata,
} from "./template.ts";

type Listener = () => void;
const keyOf = (nodeId: string, element: string) => JSON.stringify([nodeId, element]);
const nodeOf = (key: string) => (JSON.parse(key) as [string, string])[0];
function hasStreamPort(node: NodeDescriptor, element: string) {
  const step = parseTransformStepPort(element);
  return step
    ? node.transformStepShapes?.[step.output]?.[step.index] !== undefined
    : node.ports.some((port) => port.name === element);
}
/** Rebuild a list from its id order, preferring the items a patch sent. */
const merge = <T extends { id: string }>(items: T[], upserts: T[], order: string[]) => {
  const known = new Map([...items, ...upserts].map((item) => [item.id, item]));
  return order.map((id) => known.get(id)!);
};
// One id per browser tab scopes undo history; getRandomValues also works outside secure (https) contexts.
const tabId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16)).join("");
export const initialStatus = { connection: "offline" as ConnectionStatus, error: "", revision: 0, canUndo: false };
export const initialGeneration: GenerationState = { status: "idle", message: "", nodes: 0, mode: "generate" };

export class BackendStore {
  snapshot: Snapshot | null = null;
  /** Counts full snapshots: each one is a new graph (connection, loaded template, generated graph), edits are patches. */
  graphEpoch = 0;
  templateRevision = 0;
  status = initialStatus;
  generation = initialGeneration;
  generationPreview: GenerationPreview | null = null;
  private display: DisplayState = {};
  private roomData: RoomsState = emptyRooms;
  private incomingRooms: RoomsState | null = null;
  get rooms() {
    return this.roomData;
  }
  private replaceRooms(rooms: RoomsState) {
    if (rooms === this.roomData) return;
    this.roomData = rooms;
    this.emit("rooms");
  }
  setRoomElement(roomId: string, element: RoomElementData) {
    const rooms = {
      ...this.roomData,
      [roomId]: [...(this.roomData[roomId] ?? []).filter((item) => item.nodeId !== element.nodeId), element],
    };
    if (!this.snapshot || !validRooms(rooms, this.snapshot.graph)) throw Error("Invalid room element.");
    this.replaceRooms(rooms);
  }
  private nodes = new Map<string, NodeDescriptor>();
  private originals = new Map<string, NodeDescriptor>();
  private arrays = new Map<string, ArrayValue>();
  private players = new Map<string, PlayerState>();
  private edits = new Map<string, { version: number; value: unknown }>();
  private version = 0;
  private historyGroup = 0;
  beginAction() {
    this.historyGroup++;
  }
  private listeners = new Map<string, Set<Listener>>();
  private streams = new Map<string, Endpoint>();
  /** The streams this tab's WebSocket session subscribed; a new session starts with none. */
  private subscribed = new Set<string>();
  private subscriptionsScheduled = false;
  private subscription: object | null = null;
  private streamReady = false;
  readonly connection: BackendConnection;
  readonly sequencer: SequencerStore;
  readonly nodeDocuments: NodeDocumentStore;
  readonly http: ReturnType<typeof createHttpClient>;
  readonly workspace: "online" | "offline";

  constructor(
    baseUrl = "http://127.0.0.1:8000",
    fetch: typeof globalThis.fetch = (request) => globalThis.fetch(request),
    workspace: "online" | "offline" = "online",
    token?: () => Promise<string>,
  ) {
    this.workspace = workspace;
    this.http = createHttpClient(baseUrl, tabId(), fetch);
    this.connection = new BackendConnection(
      `${baseUrl.replace(/^http/, "ws")}/ws`,
      (message) => this.receive(message),
      (connection, detail) => {
        this.sequencer.connectionChanged(connection);
        this.status = { ...this.status, connection, ...(detail ? { error: detail } : {}) };
        if (connection !== "connected") {
          this.subscription = null;
          this.streamReady = false;
          this.subscribed.clear();
        }
        if (connection === "connected") {
          this.templateRevision++;
          this.emit("templates");
        }
        if (connection === "offline") {
          this.subscribed.clear();
          this.edits.clear();
          this.generationPreview = null;
          this.emit("jev-preview");
          for (const node of this.originals.values()) this.updateNode(node);
        }
        this.emit("status");
      },
      token,
    );
    this.sequencer = new SequencerStore(this.http, this.connection);
    this.nodeDocuments = new NodeDocumentStore(this, (error) =>
      this.fail(`Auto-save failed: ${error instanceof Error ? error.message : String(error)}`),
    );
  }

  private headers() {
    return { "X-History-Group": String(this.historyGroup) };
  }
  /**
   * Run an HTTP request and resolve once this tab's WebSocket state includes its effect (X-Revision), so callers
   * read their own writes. A lost connection releases the wait: the next snapshot brings the state anyway.
   */
  private call<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) {
    return unwrap(request, (response) => this.reached(Number(response.headers.get("X-Revision"))));
  }
  private reached(revision: number) {
    return new Promise<void>((resolve) => {
      const check = () => {
        if (revision > this.status.revision && this.status.connection === "connected") return;
        off();
        resolve();
      };
      const off = this.subscribe("status", check);
      check();
    });
  }
  /** Run an HTTP command; a refusal is shown in the status bar and resolves to undefined. */
  private async attempt<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) {
    try {
      return await this.call(request);
    } catch (error) {
      this.fail(error);
      return undefined;
    }
  }
  private fail(error: unknown) {
    this.status = { ...this.status, error: error instanceof Error ? error.message : String(error) };
    this.emit("status");
  }
  private async editGraph<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) {
    const document = this.nodeDocuments.current;
    const result = await this.attempt(request);
    if (result !== undefined) this.nodeDocuments.autosave(document);
    return result;
  }

  /** Playlist players over HTTP; their state streams back in frames and player.update events. */
  readonly playback = {
    play: (nodeId: string, trackId?: string) =>
      this.attempt(
        this.http.POST("/api/v1/players/{nodeId}/play", { params: { path: { nodeId } }, body: { trackId } }),
      ),
    pause: (nodeId: string) =>
      this.attempt(this.http.POST("/api/v1/players/{nodeId}/pause", { params: { path: { nodeId } } })),
    seek: (nodeId: string, position: number) =>
      this.attempt(
        this.http.POST("/api/v1/players/{nodeId}/seek", { params: { path: { nodeId } }, body: { position } }),
      ),
    search: (nodeId: string, query: string) =>
      this.attempt(
        this.http.GET("/api/v1/players/{nodeId}/search", { params: { path: { nodeId }, query: { query } } }),
      ),
    queue: (nodeId: string, trackId: string) =>
      this.attempt(
        this.http.POST("/api/v1/players/{nodeId}/playlist", { params: { path: { nodeId } }, body: { trackId } }),
      ),
    unqueue: (nodeId: string, trackId: string) =>
      this.attempt(
        this.http.DELETE("/api/v1/players/{nodeId}/playlist", { params: { path: { nodeId }, query: { trackId } } }),
      ),
  };

  /** Jev generations: accepted over HTTP (202), then reported by jev.update and jev.preview events. */
  readonly jev = {
    generate: (prompt: string, mode: "generate" | "edit") =>
      this.attempt(this.http.POST("/api/v1/generations", { body: { prompt, mode } })),
    cancel: () => this.attempt(this.http.DELETE("/api/v1/generations/current")),
  };

  /** Graph edits over HTTP; their effects reach every tab, this one included, as WebSocket patches. */
  readonly graph = {
    groupNodes: (nodeIds: string[]) =>
      this.editGraph(this.http.POST("/api/v1/graph/map-group", { body: { nodeIds }, headers: this.headers() })),
    undo: () => this.editGraph(this.http.POST("/api/v1/graph/undo", { headers: this.headers() })),
    copy: (nodeIds: string[]) =>
      this.attempt(this.http.POST("/api/v1/graph/copy", { body: { nodeIds }, headers: this.headers() })),
    paste: (graph: Graph, position: [number, number]) =>
      this.editGraph(this.http.POST("/api/v1/graph/paste", { body: { graph, position }, headers: this.headers() })),
    move: (positions: Record<string, [number, number]>, recordHistory = true) =>
      this.editGraph(
        this.http.PATCH("/api/v1/graph/positions", { body: { positions, recordHistory }, headers: this.headers() }),
      ),
    addNode: (body: {
      nodeType: string;
      nodeId: string;
      position: [number, number];
      parameters: Record<string, unknown>;
      connections: Connection[];
    }) => this.editGraph(this.http.POST("/api/v1/nodes", { body, headers: this.headers() })),
    removeNode: (nodeId: string) =>
      this.editGraph(
        this.http.DELETE("/api/v1/nodes/{nodeId}", { params: { path: { nodeId } }, headers: this.headers() }),
      ),
    configureNode: (
      nodeId: string,
      parameters: Record<string, unknown>,
      settings?: Pick<GraphNode, "transforms" | "transformGroups">,
    ) =>
      this.editGraph(
        this.http.PUT("/api/v1/nodes/{nodeId}/parameters", {
          params: { path: { nodeId } },
          body: { parameters, ...settings },
          headers: this.headers(),
        }),
      ),
    updateSubgraph: (
      nodeId: string,
      previous: SubgraphDefinition | null,
      subgraph: SubgraphDefinition,
      edit?: SubgraphEdit,
    ) =>
      this.editGraph(
        this.http.PUT("/api/v1/nodes/{nodeId}/subgraph", {
          params: { path: { nodeId } },
          body: { previous, subgraph, ...edit },
          headers: this.headers(),
        }),
      ),
    runNode: (nodeId: string, action: "start" | "stop" | "recalibrate") =>
      this.attempt(this.http.POST(`/api/v1/nodes/{nodeId}/${action}`, { params: { path: { nodeId } } })),
    connect: (source: Endpoint, target: Endpoint, connectionId?: string) =>
      this.editGraph(
        this.http.POST("/api/v1/connections", { body: { source, target, connectionId }, headers: this.headers() }),
      ),
    disconnect: (connectionId: string) =>
      this.editGraph(
        this.http.DELETE("/api/v1/connections/{connectionId}", {
          params: { path: { connectionId } },
          headers: this.headers(),
        }),
      ),
    describeType: (nodeType: string) =>
      this.call(this.http.GET("/api/v1/node-types/{nodeType}", { params: { path: { nodeType } } })),
  };

  subscribe(key: string, listener: Listener) {
    const set = this.listeners.get(key) ?? new Set();
    set.add(listener);
    this.listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (!set.size && this.listeners.get(key) === set) this.listeners.delete(key);
    };
  }
  private emit(key: string) {
    this.listeners.get(key)?.forEach((listener) => listener());
  }
  node(id: string) {
    return this.nodes.get(id) ?? null;
  }
  array(nodeId: string, element: string) {
    return this.arrays.get(keyOf(nodeId, element)) ?? null;
  }
  player(id: string) {
    return this.players.get(id) ?? null;
  }

  viewSettings(nodeId: string, viewId: string) {
    return this.display[nodeId]?.[viewId] ?? emptyViewSettings;
  }
  setViewSettings(nodeId: string, viewId: string, changes: Partial<ViewSettings>) {
    this.display = {
      ...this.display,
      [nodeId]: { ...this.display[nodeId], [viewId]: { ...this.viewSettings(nodeId, viewId), ...changes } },
    };
    this.emit(`display:${keyOf(nodeId, viewId)}`);
  }
  private replaceDisplay(display: DisplayState) {
    const keys = new Set(
      [...Object.entries(this.display), ...Object.entries(display)].flatMap(([nodeId, views]) =>
        Object.keys(views).map((viewId) => keyOf(nodeId, viewId)),
      ),
    );
    this.display = display;
    for (const key of keys) this.emit(`display:${key}`);
  }
  readonly assets = {
    roomDefinitions: async () =>
      (await unwrap(this.http.GET("/api/v1/assets/room-definitions"))) as import("./sequencer").ShowRoom[],
    putRoom: (room: import("./sequencer").ShowRoom) =>
      unwrap(
        this.http.PUT("/api/v1/assets/room-definitions/{roomId}", {
          params: { path: { roomId: room.id } },
          body: room,
        }),
      ),
    rooms: {
      list: () => unwrap(this.http.GET("/api/v1/assets/rooms")),
      read: (assetId: string) =>
        unwrap(this.http.GET("/api/v1/assets/rooms/{assetId}", { params: { path: { assetId } } })),
      save: (body: import("./assets").SavedRoom) => unwrap(this.http.POST("/api/v1/assets/rooms", { body })),
    },
    players: {
      restore: (body: import("./assets").SavedPlayer) =>
        unwrap(this.http.POST("/api/v1/assets/players/load", { body })),
      list: () => unwrap(this.http.GET("/api/v1/assets/players")),
      read: (assetId: string) =>
        unwrap(this.http.GET("/api/v1/assets/players/{assetId}", { params: { path: { assetId } } })),
      save: (body: import("./assets").SavedPlayer) => unwrap(this.http.POST("/api/v1/assets/players", { body })),
    },
  };

  readonly templates = {
    list: () => unwrap(this.http.GET("/api/v1/templates")),
    save: async (template: Template) => {
      await this.nodeDocuments.waitForSaves();
      const entry = await unwrap(
        this.http.POST("/api/v1/templates", {
          body: templateSaveBody(template),
        }),
      );
      return { id: entry.id, bytes: new Uint8Array(await this.templates.read(entry.id)) };
    },
    overwrite: (templateId: string, template: Template) =>
      unwrap(
        this.http.PUT("/api/v1/templates/{templateId}", {
          params: { path: { templateId } },
          body: templateSaveBody(template),
        }),
      ),
    read: async (templateId: string, signal?: AbortSignal) => {
      const { data, error } = await this.http.GET("/api/v1/templates/{templateId}", {
        params: { path: { templateId } },
        parseAs: "arrayBuffer",
        signal,
      });
      if (error !== undefined) throw Error(refusal(error));
      return data!;
    },
  };

  async exportTemplate(metadata?: TemplateMetadata) {
    const { graph, roomId } = await this.call(this.http.GET("/api/v1/graph"));
    // openapi-fetch widens the schema's [x, y] position tuples to number[]; the backend validated them.
    return encodeTemplate(this.makeTemplate(graph as Graph, roomId, metadata));
  }
  captureTemplate(metadata: TemplateMetadata) {
    if (this.snapshot) return this.makeTemplate(this.snapshot.graph, this.snapshot.roomId, metadata);
  }
  private makeTemplate(graph: Graph, roomId?: string | null, metadata?: TemplateMetadata): Template {
    const rooms = reconcileRooms(this.roomData, graph);
    return {
      version: 1,
      ...(roomId ? { roomId } : {}),
      graph,
      ui: this.display,
      ...(Object.keys(rooms).length ? { rooms } : {}),
      ...(metadata ? { metadata } : {}),
    };
  }
  /** View settings of a template being loaded; installed with its snapshot so the first layout sees them. */
  private incomingDisplay: DisplayState | null = null;
  async importTemplate(
    bytes: ArrayBuffer | Uint8Array,
    roomId?: string,
    context?: import("./node-document").NodePlayerContext,
  ) {
    const template = decodeTemplate(bytes);
    this.incomingDisplay = template.ui;
    this.incomingRooms = template.rooms ?? emptyRooms;
    try {
      await this.call(
        this.http.PUT("/api/v1/graph", {
          body: { graph: template.graph, roomId: roomId ?? template.metadata?.roomId ?? template.roomId, ...context },
          headers: this.headers(),
        }),
      );
      if (this.incomingDisplay) this.replaceDisplay(this.incomingDisplay);
      if (this.incomingRooms) this.replaceRooms(reconcileRooms(this.incomingRooms, template.graph));
      return template.metadata;
    } finally {
      this.incomingDisplay = null;
      this.incomingRooms = null;
    }
  }

  watchArray(nodeId: string, element: string, listener: Listener) {
    const key = keyOf(nodeId, element);
    const off = this.subscribe(`array:${key}`, listener);
    this.streams.set(key, { nodeId, element });
    this.syncSubscriptions();
    return () => {
      off();
      if (!this.listeners.get(`array:${key}`)?.size) this.streams.delete(key);
      this.syncSubscriptions();
    };
  }
  /** Coalesce view remounts and send only stream differences, one acknowledged update at a time. */
  private syncSubscriptions() {
    if (this.subscriptionsScheduled || this.subscription) return;
    this.subscriptionsScheduled = true;
    queueMicrotask(() => {
      this.subscriptionsScheduled = false;
      if (this.status.connection !== "connected" || !this.streamReady || !this.snapshot) return;
      const wanted = new Set([...this.streams].flatMap(([key, item]) => (this.canStream(item) ? [key] : [])).sort());
      const add = [...wanted].filter((key) => !this.subscribed.has(key));
      const remove = [...this.subscribed].filter((key) => !wanted.has(key)).sort();
      if (!add.length && !remove.length) return;
      const endpoints = (keys: string[]) =>
        keys.map((key) => {
          const [nodeId, element] = JSON.parse(key) as [string, string];
          return { nodeId, element };
        });
      const subscription = {};
      this.subscription = subscription;
      void this.connection.request("streams.update", { add: endpoints(add), remove: endpoints(remove) }).then(
        () => {
          if (this.subscription !== subscription) return;
          this.subscribed = wanted;
          this.subscription = null;
          this.syncSubscriptions();
        },
        (error: unknown) => {
          if (this.subscription !== subscription) return;
          this.subscription = null;
          this.subscribed.clear();
          this.fail(error);
        },
      );
    });
  }

  private canStream({ nodeId, element }: Endpoint) {
    const node = this.nodes.get(nodeId);
    if (!node) return false;
    if (!element.startsWith("@map/")) return hasStreamPort(node, element);
    const [slice, child, port] = JSON.parse(element.slice(5)) as [number, string, string];
    const definition = this.snapshot?.graph.nodes.find((item) => item.id === nodeId)?.subgraph;
    const count =
      definition?.input && definition.output
        ? (node.ports.find((item) => item.name === "input_data")?.shape[0] ?? 1)
        : 1;
    return (
      slice < count && node.children?.some((item) => item.id === child && hasStreamPort(item, port))
    );
  }

  private updateNode(node: NodeDescriptor) {
    this.originals.set(node.id, node);
    this.nodes.set(node.id, {
      ...node,
      elements: node.elements.map((element) => {
        const edit = this.edits.get(keyOf(node.id, element.name));
        return edit ? { ...element, value: edit.value } : element;
      }),
    });
    this.emit(`node:${node.id}`);
  }

  // Snapshots, frames and generation events carry their own state; every other message may advance the revision.
  private readonly exclusive: Record<string, (message: Message) => void> = {
    "templates.changed": () => {
      this.templateRevision++;
      this.emit("templates");
    },
    "show.snapshot": (message) => this.sequencer.receive(message),
    "jev.preview": (message) => this.receivePreview(message),
    "jev.update": (message) => this.receiveGeneration(message),
    error: (message) => this.receiveError(message),
    "graph.snapshot": (message) => this.receiveSnapshot(message),
    "graph.patch": (message) => this.receivePatch(message),
    frame: (message) => this.receiveFrame(message),
  };
  private readonly updates: Record<string, (message: Message) => void> = {
    "state.update": (message) => this.receiveState(message),
    "history.update": (message) => this.receiveHistory(message),
    "player.update": (message) => this.receivePlayer(message),
  };

  private receive(message: Message) {
    const exclusive = this.exclusive[message.type];
    if (exclusive) return exclusive(message);
    // Apply first: a revision is announced only once the state it names is in place.
    this.updates[message.type]?.(message);
    this.advanceRevision(message.revision);
  }
  private receivePreview(message: Message) {
    this.generationPreview = message.payload as GenerationPreview;
    this.emit("jev-preview");
  }
  private receiveGeneration(message: Message) {
    const generation = message.payload as GenerationState;
    if (generation.status === "complete" && this.generation.status === "running" && generation.mode === "generate") {
      this.replaceDisplay({});
      this.replaceRooms(this.snapshot ? reconcileRooms(emptyRooms, this.snapshot.graph) : emptyRooms);
    }
    this.generation = generation;
    if (generation.status !== "running") {
      this.generationPreview = null;
      this.emit("jev-preview");
    }
    this.emit("jev");
  }
  private receiveError(message: Message) {
    this.status = { ...this.status, error: String(message.payload.message) };
    this.emit("status");
  }
  private pruneDisplay(ids: Set<string>) {
    if (Object.keys(this.display).some((id) => !ids.has(id)))
      this.replaceDisplay(Object.fromEntries(Object.entries(this.display).filter(([id]) => ids.has(id))));
  }
  private receiveSnapshot(message: Message) {
    this.streamReady = true;
    this.snapshot = message.payload as unknown as Snapshot;
    if (this.incomingRooms) this.replaceRooms(this.incomingRooms);
    this.incomingRooms = null;
    this.replaceRooms(reconcileRooms(this.roomData, this.snapshot.graph));
    if (this.incomingDisplay) this.replaceDisplay(this.incomingDisplay);
    this.incomingDisplay = null;
    this.pruneDisplay(new Set(this.snapshot.graph.nodes.map((node) => node.id)));
    this.arrays.clear();
    this.players.clear();
    this.nodes.clear();
    this.originals.clear();
    this.edits.clear();
    for (const node of this.snapshot.nodes) this.updateNode(node);
    this.status = { ...this.status, error: "", revision: message.revision };
    this.graphEpoch++;
    // The new epoch and its graph reach React together, so no view of the previous graph acts on the new one.
    this.emit("epoch");
    this.emit("status");
    this.emit("graph");
    this.syncSubscriptions();
  }
  /** Apply an edit's delta; untouched nodes keep their descriptor, optimistic edits and streamed arrays. */
  private receivePatch(message: Message) {
    const patch = message.payload as unknown as GraphPatch;
    if (!this.snapshot || patch.base !== this.status.revision) return void this.resync();
    const kept = new Set(patch.nodeOrder);
    for (const id of [...this.originals.keys()]) if (!kept.has(id)) this.forgetNode(id);
    this.pruneDisplay(kept);
    this.snapshot = {
      ...this.snapshot,
      graph: {
        nodes: merge<GraphNode>(this.snapshot.graph.nodes, patch.nodes, patch.nodeOrder),
        connections: merge<Connection>(this.snapshot.graph.connections, patch.connections, patch.connectionOrder),
      },
      nodes: merge<NodeDescriptor>(this.snapshot.nodes, patch.descriptors, patch.nodeOrder),
    };
    this.replaceRooms(reconcileRooms(this.roomData, this.snapshot.graph));
    for (const node of patch.descriptors) this.updateNode(node);
    this.status = { ...this.status, error: "", revision: message.revision };
    this.emit("status");
    this.emit("graph");
    this.syncSubscriptions();
  }
  private forgetNode(id: string) {
    for (const map of [this.arrays, this.edits])
      for (const key of [...map.keys()]) if (nodeOf(key) === id) map.delete(key);
    this.originals.delete(id);
    this.nodes.delete(id);
    this.players.delete(id);
    this.emit(`node:${id}`);
  }
  /** Replace local state with the backend's when a patch does not follow the revision this tab holds. */
  async resync() {
    const state = await this.attempt(this.http.GET("/api/v1/graph"));
    if (state) this.receiveSnapshot({ type: "graph.snapshot", revision: state.revision, payload: state });
  }
  private receiveFrame(message: Message) {
    try {
      if (message.payload.show) this.sequencer.receiveFrame(message.payload.show as ShowFrame);
      if (message.revision !== this.status.revision) return;
      const changed = new Set<string>();
      for (const item of message.payload.values as { nodeId: string; element: string; value: ArrayValue }[]) {
        const key = keyOf(item.nodeId, item.element);
        this.arrays.set(key, item.value);
        changed.add(`array:${key}`);
      }
      for (const player of message.payload.players as PlayerState[]) {
        this.players.set(player.nodeId, player);
        changed.add(`player:${player.nodeId}`);
      }
      for (const key of changed) this.emit(key);
    } finally {
      this.connection.send("frame.ack", { sequence: message.payload.sequence });
    }
  }
  private advanceRevision(revision: number) {
    if (revision <= this.status.revision) return;
    this.status = { ...this.status, revision };
    this.emit("status");
  }
  private receiveState(message: Message) {
    const node = message.payload.node as NodeDescriptor | undefined;
    if (node) this.updateNode(node);
    if (!this.snapshot) return;
    if (node) {
      this.snapshot = {
        ...this.snapshot,
        nodes: this.snapshot.nodes.map((item) => (item.id === node.id ? node : item)),
      };
      this.syncSubscriptions();
    }
    if (message.payload.positions) {
      const positions = message.payload.positions as Record<string, [number, number]>;
      this.snapshot = {
        ...this.snapshot,
        graph: {
          ...this.snapshot.graph,
          nodes: this.snapshot.graph.nodes.map((node) =>
            positions[node.id] ? { ...node, position: positions[node.id] } : node,
          ),
        },
      };
    }
    const { nodeId, element, value } = message.payload;
    if (typeof nodeId === "string" && typeof element === "string") {
      this.snapshot = {
        ...this.snapshot,
        graph: {
          ...this.snapshot.graph,
          nodes: this.snapshot.graph.nodes.map((item) =>
            item.id === nodeId ? { ...item, parameters: { ...item.parameters, [element]: value } } : item,
          ),
        },
      };
    }
    if (node || message.payload.positions) this.emit("graph");
  }
  private receiveHistory(message: Message) {
    this.status = { ...this.status, canUndo: Boolean(message.payload.canUndo) };
    this.emit("status");
  }
  private receivePlayer(message: Message) {
    this.setPlayer(message.payload as PlayerState);
  }
  private setPlayer(player: PlayerState) {
    this.players.set(player.nodeId, player);
    this.emit(`player:${player.nodeId}`);
  }

  async command(type: string, payload: Record<string, unknown> = {}) {
    try {
      return await this.connection.request(type, { ...payload, historyGroup: this.historyGroup });
    } catch (error) {
      this.status = { ...this.status, error: error instanceof Error ? error.message : String(error) };
      this.emit("status");
      return undefined;
    }
  }

  async setElement(nodeId: string, element: string, value: unknown) {
    const document = this.nodeDocuments.current;
    const key = keyOf(nodeId, element);
    const version = ++this.version;
    this.edits.set(key, { version, value });
    const node = this.originals.get(nodeId);
    if (node) this.updateNode(node);
    const result = await this.command("element.set", { nodeId, element, value });
    if (result !== undefined) this.nodeDocuments.autosave(document);
    if (this.edits.get(key)?.version === version) {
      this.edits.delete(key);
      const current = this.originals.get(nodeId);
      if (current) this.updateNode(current);
    }
  }
}
