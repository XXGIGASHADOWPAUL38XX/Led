import { useState } from "react";
import { useBackend } from "@/api/backend-context";
import { unwrap } from "@/api/client";
import type { components } from "@/api/schema";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useRoomEditor } from "../room-context";

type Entry = components["schemas"]["PatchEntry"];

export function HardwarePatchDialog() {
  const { http } = useBackend();
  const { room } = useRoomEditor();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  if (!room?.fixtures.some((fixture) => fixture.kind === "gdtf")) return null;
  const path = { roomId: room.id };

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setLoaded(false);
        void run(async () => {
          const patch = await unwrap(http.GET("/api/v1/fixtures/rooms/{roomId}/patch", { params: { path } }));
          const ids = new Set(room.fixtures.filter(({ kind }) => kind === "gdtf").map(({ id }) => id));
          setEntries((patch.entries ?? []).filter(({ fixtureId }) => ids.has(fixtureId)));
          setLoaded(true);
        });
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Hardware patch
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[min(44rem,calc(100vw-2rem))] space-y-3" aria-describedby={undefined}>
        <DialogTitle>Hardware patch</DialogTitle>
        <ul className="max-h-[55vh] space-y-2 overflow-auto">
          {room.fixtures.flatMap((fixture) => {
            if (fixture.kind !== "gdtf") return [];
            const entry = entries.find(({ fixtureId }) => fixtureId === fixture.id);
            function update(fields: Partial<Entry>) {
              setEntries((current) =>
                current.map((item) => (item.fixtureId === fixture.id ? { ...item, ...fields } : item)),
              );
            }
            return (
              <li
                key={fixture.id}
                className="grid grid-cols-[1fr_6rem_6rem_6rem] items-center gap-2 rounded-md border border-border p-2 text-xs"
              >
                <div>
                  <p>{fixture.name}</p>
                  <p className="text-muted-foreground">{fixture.mode.name}</p>
                </div>
                {entry ? (
                  <>
                    <label>
                      Universe
                      <Input
                        type="number"
                        min={1}
                        max={63999}
                        value={entry.universe ?? 1}
                        onChange={(event) => update({ universe: event.target.valueAsNumber })}
                      />
                    </label>
                    <label>
                      Address
                      <Input
                        type="number"
                        min={1}
                        max={512}
                        value={entry.address}
                        onChange={(event) => update({ address: event.target.valueAsNumber })}
                      />
                    </label>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEntries((current) => current.filter((item) => item !== entry))}
                    >
                      Unpatch
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!loaded || busy}
                    onClick={() =>
                      setEntries((current) => [...current, { fixtureId: fixture.id, universe: 1, address: 1 }])
                    }
                  >
                    Patch
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {error}
          </p>
        )}
        <Button
          disabled={!loaded || busy}
          onClick={() =>
            void run(async () => {
              await unwrap(http.PUT("/api/v1/fixtures/rooms/{roomId}/patch", { params: { path }, body: { entries } }));
              setOpen(false);
            })
          }
        >
          Save patch
        </Button>
      </DialogContent>
    </Dialog>
  );
}
