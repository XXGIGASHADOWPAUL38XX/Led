import type { ShowRoom } from "@/api/sequencer";

export function AddressMap({
  room,
  universe,
  start,
  width,
  onAddress,
}: {
  room: ShowRoom;
  universe: number;
  start: number;
  width: number;
  onAddress: (address: number) => void;
}) {
  const fixtures = new Map(room.fixtures.map((fixture) => [fixture.id, fixture]));
  const slots = new Map<number, string>();
  for (const patch of room.hardwarePatch?.entries ?? []) {
    const fixture = fixtures.get(patch.fixtureId);
    if (patch.universe !== universe || fixture?.kind !== "gdtf") continue;
    const footprint = Math.max(...fixture.mode.channels.flatMap((channel) => channel.offsets));
    for (let address = patch.address; address < patch.address + footprint; address++) {
      slots.set(address, fixture.name);
    }
  }
  return (
    <details className="space-y-2 rounded-md border p-2 text-xs">
      <summary className="cursor-pointer">
        Universe {universe} address map · {slots.size}/512 used
      </summary>
      <div className="grid grid-cols-[repeat(32,minmax(0,1fr))] gap-0.5">
        {Array.from({ length: 512 }, (_, index) => {
          const address = index + 1;
          const owner = slots.get(address);
          const proposed = address >= start && address < start + width;
          return (
            <button
              type="button"
              key={address}
              tabIndex={-1}
              title={`${address} · ${owner ?? "Free"}`}
              aria-label={`Channel ${address}, ${owner ?? "free"}`}
              onClick={() => onAddress(address)}
              className={`aspect-square min-h-1 rounded-[1px] ${proposed ? (owner ? "bg-amber-400" : "bg-primary") : owner ? "bg-muted-foreground" : "bg-muted"}`}
            />
          );
        })}
      </div>
      <p className="text-muted-foreground">Click a channel to set the start address.</p>
    </details>
  );
}
