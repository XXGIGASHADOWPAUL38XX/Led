import { useState } from "react";
import type { ShowRoom } from "@/api/sequencer";
import { SearchInput } from "@/components/ui/input";

export function FixtureTable({
  room,
  selected,
  onSelectionChange,
}: {
  room: ShowRoom;
  selected: string[];
  onSelectionChange: (selection: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [groupId, setGroupId] = useState("");
  const [sort, setSort] = useState("name");
  const [anchor, setAnchor] = useState<string>();
  const patches = new Map(room.hardwarePatch?.entries?.map((item) => [item.fixtureId, item]));
  const groups = new Map(room.fixtureGroups.flatMap((group) => group.fixtureIds.map((id) => [id, group] as const)));
  const terms = query.toLowerCase().trim().split(/\s+/);
  const rows = room.fixtures
    .filter((fixture) => {
      const patch = patches.get(fixture.id);
      const model =
        fixture.kind === "gdtf"
          ? `${fixture.manufacturer} ${fixture.model} ${fixture.mode.name}`
          : fixture.kind.replaceAll("_", " ");
      const group = groups.get(fixture.id);
      const text = `${fixture.name} ${model} ${group?.name ?? ""}`.toLowerCase();
      return (
        terms.every((term) => text.includes(term)) &&
        (!groupId || group?.id === groupId) &&
        (filter === "all" || (filter === "unpatched" ? fixture.kind === "gdtf" && !patch : !!patch))
      );
    })
    .sort((a, b) => {
      const pa = patches.get(a.id),
        pb = patches.get(b.id);
      return (
        (sort === "address"
          ? (pa?.universe ?? Infinity) - (pb?.universe ?? Infinity) ||
            (pa?.address ?? Infinity) - (pb?.address ?? Infinity)
          : 0) || a.name.localeCompare(b.name, undefined, { numeric: true })
      );
    });

  function select(id: string, range: boolean, additive: boolean) {
    const start = rows.findIndex((fixture) => fixture.id === anchor);
    const end = rows.findIndex((fixture) => fixture.id === id);
    if (range && start >= 0) {
      const ids = rows.slice(Math.min(start, end), Math.max(start, end) + 1).map((fixture) => fixture.id);
      onSelectionChange(additive ? [...new Set([...selected, ...ids])] : ids);
      return;
    }
    setAnchor(id);
    onSelectionChange(
      additive ? (selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]) : [id],
    );
  }

  return (
    <section aria-label="Fixtures" className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <SearchInput
          className="min-w-36 flex-1"
          aria-label="Find installed fixtures"
          placeholder="Find installed fixtures…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Patch status"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="rounded-md border bg-background px-2 text-xs"
        >
          <option value="all">All fixtures</option>
          <option value="patched">Patched</option>
          <option value="unpatched">Unpatched</option>
        </select>
        {room.fixtureGroups.length > 0 && (
          <select
            aria-label="Filter by fixture group"
            value={groupId}
            onChange={(event) => setGroupId(event.target.value)}
            className="rounded-md border bg-background px-2 text-xs"
          >
            <option value="">All groups</option>
            {room.fixtureGroups.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Sort fixtures"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
          className="rounded-md border bg-background px-2 text-xs"
        >
          <option value="name">Name</option>
          <option value="address">Address</option>
        </select>
      </div>
      <div className="max-h-[50vh] overflow-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-card text-muted-foreground">
            <tr>
              <th scope="col" className="w-9 p-2">
                <input
                  type="checkbox"
                  aria-label="Select all visible fixtures"
                  checked={rows.length > 0 && rows.every(({ id }) => selected.includes(id))}
                  onChange={(event) =>
                    onSelectionChange(
                      event.target.checked
                        ? [...new Set([...selected, ...rows.map(({ id }) => id)])]
                        : selected.filter((id) => !rows.some((row) => row.id === id)),
                    )
                  }
                />
              </th>
              <th scope="col" className="p-2">
                Fixture
              </th>
              <th scope="col" className="p-2">
                Group
              </th>
              <th scope="col" className="p-2">
                DMX range
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((fixture) => {
              const patch = patches.get(fixture.id);
              const active = selected.includes(fixture.id);
              const end =
                patch && fixture.kind === "gdtf"
                  ? patch.address + Math.max(...fixture.mode.channels.flatMap((c) => c.offsets)) - 1
                  : 0;
              return (
                <tr key={fixture.id} className={`hover:bg-accent/60 border-t ${active ? "bg-accent" : ""}`}>
                  <td className="p-2">
                    <input
                      type="checkbox"
                      aria-label={`Select ${fixture.name}`}
                      checked={active}
                      onChange={() => select(fixture.id, false, true)}
                    />
                  </td>
                  <td className="p-2">
                    <button
                      className="text-left font-medium hover:underline"
                      type="button"
                      onClick={(event) => select(fixture.id, event.shiftKey, event.ctrlKey || event.metaKey)}
                    >
                      {fixture.name}
                    </button>
                    <div className="text-muted-foreground">
                      {fixture.kind === "gdtf"
                        ? `${fixture.manufacturer} ${fixture.model} · ${fixture.mode.name}`
                        : fixture.kind.replaceAll("_", " ")}
                    </div>
                  </td>
                  <td className="p-2 text-muted-foreground">{groups.get(fixture.id)?.name ?? "—"}</td>
                  <td className="p-2 whitespace-nowrap tabular-nums">
                    {patch
                      ? `U${patch.universe} · ${patch.address}${end > patch.address ? `–${end}` : ""}`
                      : fixture.kind === "gdtf"
                        ? "Unpatched"
                        : "Preview only"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="p-4 text-xs text-muted-foreground">No matching fixtures.</p>}
      </div>
      <p className="text-xs text-muted-foreground">
        {rows.length} fixtures · {selected.length} selected
      </p>
    </section>
  );
}
