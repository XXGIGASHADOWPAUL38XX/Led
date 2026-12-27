import type { BackendStore } from "./store";
import { unwrap, refusal } from "./client.ts";
import { encodeMessage } from "./protocol.ts";
import {
  decodeTemplate,
  encodeTemplate,
  metadataForFilename,
  type Template,
  type TemplateMetadata,
} from "./template.ts";

export type NodeTemplateOrigin = { kind: "library" | "version"; id: string; roomId: string | null };
export type NodePlayerContext = { playerId?: string; roomOnly?: boolean };

export function playerContext(search: string): NodePlayerContext {
  const params = new URLSearchParams(search);
  return params.get("roomOnly") === "1" ? { roomOnly: true } : { playerId: params.get("player") ?? undefined };
}

export function nodeTemplateUrl(name: string, mode: "online" | "offline" = "online", context?: NodePlayerContext) {
  const query =
    mode === "offline"
      ? ""
      : context?.roomOnly
        ? "?roomOnly=1"
        : context?.playerId
          ? `?player=${encodeURIComponent(context.playerId)}`
          : "";
  return `/node/${mode}${query}#${encodeURIComponent(name)}`;
}

export const nodeDocumentKey = (name: string, origin?: NodeTemplateOrigin, context?: NodePlayerContext) =>
  JSON.stringify([name, origin ?? null, context?.playerId ?? null, context?.roomOnly ?? false]);
type Document = { key: string; metadata: TemplateMetadata; origin?: NodeTemplateOrigin; context?: NodePlayerContext };
const aborted = () => new DOMException("Node navigation changed", "AbortError");

/** Serialize graph activation; stale reads cannot overwrite a newer navigation. */
export class NodeDocumentStore {
  current: Document | null = null;
  private listeners = new Set<() => void>();
  private pending: Promise<void> = Promise.resolve();
  private active: { key: string; promise: Promise<Document>; controller: AbortController } | null = null;
  private generation = 0;
  private epoch = -1;
  private queued = new Map<string, Template>();
  private saving = false;
  private saves: Promise<void> = Promise.resolve();
  private backend: BackendStore;
  private readonly saveFailed: (error: unknown) => void;
  constructor(backend: BackendStore, saveFailed: (error: unknown) => void) {
    this.backend = backend;
    this.saveFailed = saveFailed;
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  adopt(name: string, origin: NodeTemplateOrigin, metadata: TemplateMetadata, context?: NodePlayerContext) {
    this.activate({ key: nodeDocumentKey(name, origin, context), metadata, origin, context });
  }
  private activate(document: Document) {
    this.current = document;
    this.epoch = this.backend.graphEpoch;
    this.listeners.forEach((listener) => listener());
    return document;
  }
  autosave(document: Document | null) {
    const origin = document?.origin;
    if (!document || origin?.kind !== "library" || document !== this.current || this.epoch !== this.backend.graphEpoch)
      return;
    const template = this.backend.captureTemplate(document.metadata);
    if (!template) return;
    this.queued.set(origin.id, template);
    if (!this.saving) this.saves = this.writeQueued();
  }
  private async writeQueued() {
    this.saving = true;
    try {
      for (const [id, template] of this.queued) {
        this.queued.delete(id);
        try {
          await this.backend.templates.overwrite(id, template);
        } catch (error) {
          this.saveFailed(error);
        }
      }
    } finally {
      this.saving = false;
    }
  }
  waitForSaves() {
    return this.saves;
  }
  cancel(key: string) {
    if (this.active?.key !== key) return;
    this.generation++;
    this.active.controller.abort();
    this.active = null;
  }
  private async read(
    name: string,
    origin: NodeTemplateOrigin | undefined,
    signal: AbortSignal,
    context?: NodePlayerContext,
  ) {
    if (origin?.kind === "version") {
      const document = await unwrap(
        this.backend.http.GET("/api/v1/sequencer/templates/versions/{templateId}", {
          params: {
            path: { templateId: origin.id },
            query: { roomId: origin.roomId ?? "default", playerId: context?.playerId },
          },
          signal,
        }),
      );
      return { template: decodeTemplate(encodeMessage({ type: "template", payload: document })), origin };
    }
    if (origin?.kind === "library")
      return { template: decodeTemplate(await this.backend.templates.read(origin.id, signal)), origin };
    const { data, error, response } = await this.backend.http.GET("/api/v1/templates/by-name/{name}", {
      params: { path: { name } },
      parseAs: "arrayBuffer",
      signal,
    });
    if (error !== undefined) throw Error(refusal(error));
    const template = decodeTemplate(data!);
    const id = response.headers.get("X-Template-Id");
    const resolved = id
      ? { kind: "library" as const, id: decodeURIComponent(id), roomId: template.metadata?.roomId ?? null }
      : undefined;
    return { template, origin: resolved };
  }
  open(name: string, origin?: NodeTemplateOrigin, document?: Template, context?: NodePlayerContext): Promise<Document> {
    const key = nodeDocumentKey(name, origin, context);
    if (this.active?.key === key) return this.active.promise;
    if (
      !document &&
      this.epoch === this.backend.graphEpoch &&
      (this.current?.key === key ||
        (!origin &&
          this.current?.metadata.name === name &&
          this.current.key === nodeDocumentKey(name, this.current.origin, context)))
    )
      return Promise.resolve(this.current!);
    this.active?.controller.abort();
    const controller = new AbortController(),
      generation = ++this.generation,
      previous = this.pending;
    const promise = (async () => {
      await this.waitForSaves();
      const loaded = document
        ? { template: document, origin }
        : await this.read(name, origin, controller.signal, context);
      const { template } = loaded;
      await previous;
      if (generation !== this.generation) throw aborted();
      await this.backend.importTemplate(
        encodeTemplate(template),
        template.metadata?.roomId ?? template.roomId ?? origin?.roomId ?? undefined,
        context,
      );
      if (generation !== this.generation) throw aborted();
      return this.activate({
        key,
        metadata: template.metadata ?? metadataForFilename(name),
        origin: loaded.origin,
        context,
      });
    })();
    this.pending = promise.then(
      () => {},
      () => {},
    );
    this.active = { key, promise, controller };
    void this.pending.then(() => {
      if (this.active?.promise === promise) this.active = null;
    });
    return promise;
  }
}
