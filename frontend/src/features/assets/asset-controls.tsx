import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen } from "lucide-react";
import { useBackend } from "@/api/backend-context";
import type { TemplateEntry, TemplateMetadata } from "@/api/template";
import { MAX_TEMPLATE_BYTES } from "@/api/template";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveFile } from "@/lib/files/save-file";
import { AssetSaveForm, type AssetKind, type RoomOption } from "./asset-save-form";
import { AssetLibraryTable } from "./asset-library-table";

/** All domain persistence lives in adapters; this component owns only dialog and file-picker state. */
export function AssetControls({
  kind,
  metadata: initial,
  rooms = [],
  disabled,
  list,
  initialize,
  load,
  loadFile,
  save,
}: {
  kind: AssetKind;
  metadata: TemplateMetadata;
  rooms?: readonly RoomOption[];
  disabled: boolean;
  list: () => Promise<TemplateEntry[]>;
  initialize?: (props: {
    initialRoomId: string;
    disabled: boolean;
    onCancel: () => void;
    perform: (operation: () => Promise<TemplateMetadata>) => void;
  }) => ReactNode;
  load: (id: string, roomId: string) => Promise<TemplateMetadata>;
  loadFile: (bytes: Uint8Array, roomId: string) => Promise<TemplateMetadata>;
  save: (metadata: TemplateMetadata) => Promise<Uint8Array>;
}) {
  const backend = useBackend(),
    cache = useQueryClient();
  const revision = useSyncExternalStore(
    useCallback((listener) => backend.subscribe("templates", listener), [backend]),
    () => backend.templateRevision,
    () => 0,
  );
  const [open, setOpen] = useState(false),
    [saving, setSaving] = useState(false),
    [initializing, setInitializing] = useState(false),
    [busy, setBusy] = useState(false);
  const [metadata, setMetadata] = useState(initial),
    [selected, select] = useState("");
  const [search, setSearch] = useState(""),
    [roomId, setRoom] = useState("");
  const [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const extension = { nodes: ".led", offline: ".led", rooms: ".ledroom", players: ".ledplayer" }[kind];
  useEffect(() => {
    void cache.invalidateQueries({ queryKey: ["assets", kind] });
  }, [cache, kind, revision]);
  const library = useQuery({
    queryKey: ["assets", kind],
    queryFn: list,
    enabled: open && !disabled,
    staleTime: Infinity,
  });
  const entries = (library.data ?? []).filter((entry) =>
    [entry.metadata.name, entry.metadata.author, entry.metadata.genre].some((value) =>
      value?.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const needsRoom = kind === "nodes" && !rooms.some((room) => room.id === roomId);
  async function perform(operation: () => Promise<TemplateMetadata>, success: string) {
    setBusy(true);
    setError("");
    try {
      setMetadata(await operation());
      setMessage(success);
      setSaving(false);
      setInitializing(false);
      setOpen(false);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setError(error instanceof Error ? error.message : "Asset operation failed");
    } finally {
      setBusy(false);
    }
  }
  const label = {
    nodes: "Node templates",
    offline: "Offline nodes",
    rooms: "Room templates",
    players: "Player templates",
  }[kind];
  return (
    <div className="space-y-1 text-xs">
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          setMetadata(initial);
        }}
      >
        <FolderOpen />
        {label}
      </Button>
      <input
        ref={input}
        className="hidden"
        type="file"
        accept={kind === "players" ? ".ledplayer,.ledshow" : extension}
        aria-label={`Open ${kind} file`}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file || disabled || busy) return;
          void perform(async () => {
            if (file.size > MAX_TEMPLATE_BYTES) throw Error("Asset exceeds 64 MB");
            return loadFile(new Uint8Array(await file.arrayBuffer()), roomId);
          }, `Loaded ${file.name}`);
        }}
      />
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) {
            setOpen(value);
            if (!value) {
              setSaving(false);
              setInitializing(false);
            }
          }
        }}
      >
        <DialogContent
          aria-describedby={`asset-${kind}-help`}
          className="max-h-[90vh] w-[min(92vw,720px)] overflow-y-auto"
          onInteractOutside={(event) => {
            if (saving) event.preventDefault();
          }}
        >
          <DialogTitle className="text-sm font-semibold">
            {saving ? `Save ${kind}` : initializing ? "Init template" : label}
          </DialogTitle>
          <p id={`asset-${kind}-help`} className="my-3 text-xs text-muted-foreground">
            {saving
              ? "Save to the library and download a portable file."
              : initializing
                ? "Choose a player for playback and offline outputs, or start with room fixtures only."
                : "Search saved files or open a file from your computer."}
          </p>
          {initializing && initialize ? (
            initialize({
              initialRoomId: roomId || initial.roomId || "",
              disabled: busy || disabled,
              onCancel: () => setInitializing(false),
              perform: (operation) => void perform(operation, "Initialized template"),
            })
          ) : saving ? (
            <AssetSaveForm
              key={JSON.stringify(metadata)}
              kind={kind}
              metadata={metadata}
              rooms={rooms}
              disabled={busy || disabled}
              onCancel={() => setSaving(false)}
              onSave={(information) => {
                void perform(async () => {
                  await saveFile(`${information.name}${extension}`, () => save(information), {
                    description: label,
                    extension,
                  });
                  return information;
                }, `Saved ${information.name}`);
              }}
            />
          ) : (
            <div className="space-y-3">
              <Input
                type="search"
                aria-label={`Search ${kind}`}
                placeholder="Search…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {kind === "nodes" && (
                <div className="space-y-1">
                  <label id="node-room-label">Room for existing templates</label>
                  <Select value={roomId} onValueChange={setRoom}>
                    <SelectTrigger aria-labelledby="node-room-label" className="w-full">
                      <SelectValue placeholder="Choose a room" />
                    </SelectTrigger>
                    <SelectContent>
                      {rooms.map((room) => (
                        <SelectItem key={room.id} value={room.id}>
                          {room.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {library.isPending && <p role="status">Loading…</p>}
              {library.error && <p role="alert">{library.error.message}</p>}
              <AssetLibraryTable
                kind={kind}
                rooms={rooms}
                entries={entries}
                selectedId={selected}
                onSelect={(id) => {
                  select(id);
                  if (kind === "nodes") setRoom(library.data?.find((entry) => entry.id === id)?.metadata.roomId ?? "");
                  setError("");
                }}
                disabled={busy || disabled}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={!selected || busy || disabled || needsRoom}
                  onClick={() => {
                    void perform(() => load(selected, roomId), "Loaded selected file");
                  }}
                >
                  Load selected
                </Button>
                {initialize && (
                  <Button
                    variant="outline"
                    disabled={busy || disabled}
                    onClick={() => {
                      setError("");
                      setInitializing(true);
                    }}
                  >
                    Init template…
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={busy || disabled || needsRoom}
                  onClick={() => input.current?.click()}
                >
                  Open file…
                </Button>
                <Button variant="outline" disabled={busy || disabled} onClick={() => setSaving(true)}>
                  {kind === "offline" ? "Export offline node" : `Save ${kind}`}
                </Button>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive mt-3 text-xs">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
      {message && (
        <p role="status" className="text-2xs text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
