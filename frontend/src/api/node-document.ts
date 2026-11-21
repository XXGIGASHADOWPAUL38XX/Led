import type { BackendStore } from "./store";
import { unwrap, refusal } from "./client";
import { encodeMessage } from "./protocol";
import { decodeTemplate, encodeTemplate, metadataForFilename, type Template, type TemplateMetadata } from "./template";

export type NodeTemplateOrigin = { kind: "library" | "version"; id: string; roomId: string | null };
export const nodeTemplateUrl = (name: string) => `/node#${encodeURIComponent(name)}`;
export const nodeDocumentKey = (name: string, origin?: NodeTemplateOrigin) => JSON.stringify([name, origin ?? null]);
type Document = { key: string; metadata: TemplateMetadata; origin?: NodeTemplateOrigin };
const aborted = () => new DOMException("Node navigation changed", "AbortError");

/** Serialize graph activation; stale reads cannot overwrite a newer navigation. */
export class NodeDocumentStore {
  current: Document | null = null;
  private listeners = new Set<() => void>();
  private pending: Promise<void> = Promise.resolve();
  private active: { key: string; promise: Promise<Document>; controller: AbortController } | null = null;
  private generation = 0;
  private backend: BackendStore;
  constructor(backend: BackendStore) {
    this.backend = backend;
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  adopt(name: string, origin: NodeTemplateOrigin, metadata: TemplateMetadata) {
    this.current = { key: nodeDocumentKey(name, origin), metadata, origin };
    this.listeners.forEach((listener) => listener());
  }
  cancel(key: string) {
    if (this.active?.key !== key) return;
    this.generation++;
    this.active.controller.abort();
    this.active = null;
  }
  async read(name: string, origin: NodeTemplateOrigin | undefined, signal: AbortSignal): Promise<Template> {
    if (origin?.kind === "version") {
      const document = await unwrap(
        this.backend.http.GET("/api/v1/sequencer/templates/versions/{templateId}", {
          params: { path: { templateId: origin.id }, query: { roomId: origin.roomId ?? "default" } },
          signal,
        }),
      );
      return decodeTemplate(encodeMessage({ type: "template", payload: document }));
    }
    if (origin?.kind === "library") return decodeTemplate(await this.backend.templates.read(origin.id, signal));
    const { data, error } = await this.backend.http.GET("/api/v1/templates/by-name/{name}", {
      params: { path: { name } },
      parseAs: "arrayBuffer",
      signal,
    });
    if (error !== undefined) throw Error(refusal(error));
    return decodeTemplate(data!);
  }
  open(name: string, origin?: NodeTemplateOrigin, document?: Template): Promise<Document> {
    const key = nodeDocumentKey(name, origin);
    if (this.active?.key === key) return this.active.promise;
    if ((!document && this.current?.key === key) || (!origin && !document && this.current?.metadata.name === name))
      return Promise.resolve(this.current!);
    this.active?.controller.abort();
    const controller = new AbortController(),
      generation = ++this.generation,
      previous = this.pending;
    const promise = (async () => {
      const template = document ?? (await this.read(name, origin, controller.signal));
      await previous;
      if (generation !== this.generation) throw aborted();
      await this.backend.importTemplate(
        encodeTemplate(template),
        template.metadata?.roomId ?? template.roomId ?? origin?.roomId ?? undefined,
      );
      if (generation !== this.generation) throw aborted();
      this.current = { key, metadata: template.metadata ?? metadataForFilename(name), origin };
      this.listeners.forEach((listener) => listener());
      return this.current;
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
