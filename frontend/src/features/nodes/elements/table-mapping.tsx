import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input, SearchInput } from "@/components/ui/input";
import { Table } from "@/components/ui/table";

const PAGE_SIZE = 10;

type Row = { id: string; key: string; originalKey: string; value: string };
type Edit = { base: string; rows: Row[] };

export function TableMapping({
  label,
  saved,
  disabled,
  onApply,
}: {
  label: string;
  saved: string;
  disabled?: boolean;
  onApply: (value: string) => void;
}) {
  const savedRows = useMemo(
    () =>
      Object.entries(JSON.parse(saved)).map(([key, value], index) => ({
        id: String(index),
        key,
        originalKey: key,
        value: JSON.stringify(value),
      })),
    [saved],
  );
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const draft = edit?.base === saved ? edit.rows : null;
  const search = query.trim().toLowerCase();
  const matches = (draft ?? savedRows).filter(
    ({ key, originalKey }) => key.toLowerCase().includes(search) || originalKey.toLowerCase().includes(search),
  );
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const rows = matches.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  function update(rows: Row[]) {
    setEdit({ base: saved, rows });
    setError("");
  }

  function apply(rows: Row[]) {
    const keys = new Set<string>();
    const entries: [string, unknown][] = [];
    for (const { key, value } of rows) {
      const normalized = key.trim().toLowerCase();
      if (!normalized || keys.has(normalized)) {
        setError("Enter a distinct key for each row.");
        return;
      }
      try {
        entries.push([key, JSON.parse(value)]);
      } catch {
        setError(`Enter a valid JSON value for “${key}”.`);
        return;
      }
      keys.add(normalized);
    }
    const value = JSON.stringify(Object.fromEntries(entries));
    if (value === JSON.stringify(JSON.parse(saved))) setEdit(null);
    else onApply(value);
  }

  return (
    <div className="nodrag nopan space-y-2">
      <SearchInput
        aria-label="Search mapping keys"
        placeholder="Search keys…"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setPage(0);
        }}
      />
      <Table
        aria-label={label}
        className="table-fixed text-2xs [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1"
        containerClassName="rounded-md"
      >
        <thead>
          <tr>
            <th scope="col">Key</th>
            <th scope="col">Value</th>
            {draft && (
              <th className="w-8" scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {(["key", "value"] as const).map((field) => (
                <td key={field}>
                  {draft ? (
                    <Input
                      aria-label={`Mapping ${field}${row.originalKey ? ` for ${row.originalKey}` : ""}`}
                      placeholder={field === "key" ? "Key" : "JSON value"}
                      className="h-6 px-1.5 py-0 text-2xs"
                      value={row[field]}
                      disabled={disabled}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        update(draft.map((item) => (item.id === row.id ? { ...item, [field]: value } : item)));
                      }}
                    />
                  ) : (
                    <span className="block truncate" title={row[field]}>
                      {row[field]}
                    </span>
                  )}
                </td>
              ))}
              {draft && (
                <td className="!px-0">
                  <IconButton
                    label={`Remove ${row.key || "mapping row"}`}
                    size="inline"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => update(draft.filter((item) => item.id !== row.id))}
                  >
                    <X />
                  </IconButton>
                </td>
              )}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={draft ? 3 : 2} className="text-muted-foreground">
                {search ? "No matching keys." : "No mappings."}
              </td>
            </tr>
          )}
        </tbody>
      </Table>
      {pages > 1 && (
        <div className="flex items-center justify-between">
          <IconButton
            label="Previous mapping page"
            variant="ghost"
            size="inline"
            disabled={!currentPage}
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronLeft />
          </IconButton>
          <span className="text-2xs text-muted-foreground" aria-live="polite">
            {currentPage + 1} / {pages}
          </span>
          <IconButton
            label="Next mapping page"
            variant="ghost"
            size="inline"
            disabled={currentPage + 1 >= pages}
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronRight />
          </IconButton>
        </div>
      )}
      {draft ? (
        <div className="flex justify-between gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              update([...draft, { id: crypto.randomUUID(), key: "", originalKey: "", value: "" }]);
              setQuery("");
              setPage(Math.floor(draft.length / PAGE_SIZE));
            }}
          >
            Add row
          </Button>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                setEdit(null);
                setError("");
              }}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={disabled} onClick={() => apply(draft)}>
              Apply
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => update(savedRows)}>
          Edit mapping
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive text-2xs">
          {error}
        </p>
      )}
    </div>
  );
}
