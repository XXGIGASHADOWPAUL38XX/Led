import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/input";
import { useFixtureCatalog } from "./use-fixture-catalog";

const PAGE_SIZE = 10;

export function FixtureCatalogBrowser({
  busy,
  selectedRevision,
  onSelect,
}: {
  busy: boolean;
  selectedRevision?: number | null;
  onSelect: (revision: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const catalog = useFixtureCatalog();
  const filter = query.trim().toLowerCase();
  const index = useMemo(
    () =>
      (catalog.data ?? []).map((fixture) => ({
        fixture,
        text: [fixture.manufacturer, fixture.fixture, fixture.name, fixture.long_name].join(" ").toLowerCase(),
      })),
    [catalog.data],
  );
  const results = useMemo(() => {
    if (!filter) return index;
    const terms = filter.split(/\s+/);
    return index.filter(({ text }) => terms.every((term) => text.includes(term)));
  }, [index, filter]);
  const offset = page * PAGE_SIZE;
  const fixtures = results.slice(offset, offset + PAGE_SIZE);
  const hasNext = results.length > offset + PAGE_SIZE;

  return (
    <section aria-label="Fixture catalog" className="space-y-2">
      <SearchInput
        autoFocus
        aria-label="Search fixture models or manufacturers"
        placeholder="Search fixture models or manufacturers"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(0);
        }}
      />
      {catalog.isPending ? (
        <p role="status" className="text-xs text-muted-foreground">
          Loading fixtures…
        </p>
      ) : catalog.isLoadingError ? (
        <p role="alert" className="text-destructive text-xs">
          {catalog.error.message}
        </p>
      ) : fixtures.length ? (
        <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {fixtures.map(({ fixture }) => (
            <li key={fixture.rid}>
              <button
                type="button"
                aria-pressed={selectedRevision === fixture.rid}
                className="hover:bg-accent aria-pressed:bg-accent flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs disabled:opacity-50"
                disabled={busy}
                onClick={() => onSelect(fixture.rid)}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{fixture.fixture || fixture.name}</span>
                  <span className="block truncate text-muted-foreground">
                    {fixture.manufacturer} · {fixture.revision}
                  </span>
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {fixture.modes.length} {fixture.modes.length === 1 ? "mode" : "modes"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          {filter ? "No fixtures match your search." : "No fixtures available."}
        </p>
      )}
      {(page > 0 || hasNext) && (
        <div className="flex items-center justify-between gap-2">
          <span aria-live="polite" className="text-xs text-muted-foreground">
            Page {page + 1}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button size="sm" variant="outline" disabled={busy || !hasNext} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
