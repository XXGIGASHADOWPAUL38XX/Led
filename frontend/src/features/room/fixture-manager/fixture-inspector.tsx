import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ShowFixture, ShowRoom } from "@/api/sequencer";
import { FixturePicker } from "../hardware/fixture-picker";
import { AddressMap } from "./address-map";
import { FixtureChannels } from "./fixture-channels";
import type { RigOperation } from "./use-rig-editor";

export function FixtureInspector({
  room,
  ids,
  busy,
  onPreview,
  locate,
}: {
  room: ShowRoom;
  ids: string[];
  busy: boolean;
  onPreview: (operations: RigOperation[]) => Promise<void>;
  locate: (fixtureId: string) => void;
}) {
  const fixtures = ids.flatMap((id) => room.fixtures.find((fixture) => fixture.id === id) ?? []);
  const first = fixtures[0];
  const entry = room.hardwarePatch?.entries?.find(({ fixtureId }) => fixtureId === first?.id);
  const [name, setName] = useState(first?.name ?? "");
  const [universe, setUniverse] = useState(entry?.universe ?? 1);
  const [address, setAddress] = useState(entry?.address ?? 1);
  const [numbered, setNumbered] = useState(true);
  const submit = (operation: RigOperation) => {
    void onPreview([operation]).catch(() => {});
  };
  if (!first)
    return (
      <p className="text-xs text-muted-foreground">Select fixtures to edit their names, profiles, or addresses.</p>
    );
  const canPatch = fixtures.every((fixture) => fixture.kind === "gdtf");
  const width = fixtures.reduce(
    (sum, item) => sum + (item.kind === "gdtf" ? Math.max(...item.mode.channels.flatMap(({ offsets }) => offsets)) : 0),
    0,
  );
  const patches = room.hardwarePatch?.entries ?? [];
  const canUnpatch = patches.some(({ fixtureId }) => ids.includes(fixtureId));
  const duplicate = () => {
    const copies = fixtures.map((fixture): ShowFixture => ({
      ...fixture,
      id: `room-fixture:${crypto.randomUUID()}`,
      name: `${fixture.name} copy`,
      position: [fixture.position[0] + 0.6, fixture.position[1], fixture.position[2]],
    }));
    submit({ kind: "add", fixtures: copies });
  };
  return (
    <section aria-label="Fixture details" className="min-w-0 space-y-4 rounded-lg border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">{ids.length === 1 ? first.name : `${ids.length} fixtures`}</h3>
        {ids.length === 1 && (
          <Button size="sm" variant="ghost" onClick={() => locate(first.id)}>
            Locate in room
          </Button>
        )}
      </div>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit({
            kind: "rename",
            names: Object.fromEntries(
              ids.map((id, index) => [id, ids.length > 1 && numbered ? `${name.trim()} ${index + 1}` : name.trim()]),
            ),
          });
        }}
      >
        <label className="block space-y-1">
          <span>{ids.length === 1 ? "Name" : "New names"}</span>
          <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={194} />
        </label>
        {ids.length > 1 && (
          <label className="flex gap-2">
            <input type="checkbox" checked={numbered} onChange={(event) => setNumbered(event.target.checked)} /> Number
            in selection order
          </label>
        )}
        <Button type="submit" size="sm" variant="outline" disabled={busy || !name.trim()}>
          Review rename
        </Button>
      </form>
      {canPatch && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit(
              ids.length > 1
                ? { kind: "autoPatch", fixtureIds: ids, universe, start: address }
                : {
                    kind: "patch",
                    entries: [{ fixtureId: first.id, universe, address }],
                  },
            );
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span>Universe</span>
              <Input
                type="number"
                min={1}
                max={63999}
                required
                value={universe || ""}
                onChange={(event) => setUniverse(event.target.valueAsNumber)}
              />
            </label>
            <label className="space-y-1">
              <span>{ids.length === 1 ? "Start address" : "Start looking at"}</span>
              <Input
                type="number"
                min={1}
                max={512}
                required
                value={address || ""}
                onChange={(event) => setAddress(event.target.valueAsNumber)}
              />
            </label>
          </div>
          <AddressMap room={room} universe={universe} start={address} width={width} onAddress={setAddress} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="outline" disabled={busy}>
              {ids.length > 1 ? "Review auto-address" : "Review patch"}
            </Button>
            {ids.length === 1 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || !universe || !address}
                onClick={() => submit({ kind: "autoPatch", fixtureIds: ids, universe, start: address })}
              >
                Find free address
              </Button>
            )}
          </div>
        </form>
      )}
      {ids.length === 1 && entry && <FixtureChannels roomId={room.id} fixtureId={first.id} />}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button size="sm" variant="outline" disabled={busy} onClick={duplicate}>
          Duplicate
        </Button>
        {fixtures.every(({ kind }) => kind !== "leds_band" && kind !== "led_video_panel") && (
          <FixturePicker
            replacement
            disabled={busy}
            onConfirm={(profile, mode) =>
              onPreview([
                {
                  kind: "replace",
                  fixtureIds: ids,
                  manufacturer: profile.manufacturer,
                  model: profile.model,
                  profileRevision: profile.revision,
                  mode,
                },
              ])
            }
          />
        )}
        {canUnpatch && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => submit({ kind: "unpatch", fixtureIds: ids })}
          >
            Unpatch
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="text-destructive"
          disabled={busy}
          onClick={() => submit({ kind: "delete", fixtureIds: ids })}
        >
          {ids.length === 1 ? "Delete fixture" : "Delete selected"}
        </Button>
      </div>
    </section>
  );
}
