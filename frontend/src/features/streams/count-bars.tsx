import { useMemo, useState } from "react";
import type { ArrayValue } from "@/api/protocol";
import { SliderElement } from "../nodes/elements";

const PAGE_SIZE = 12;

export function CountBars({ pairs, title }: { pairs: ArrayValue; title: string }) {
  const [page, setPage] = useState(0);
  const { data } = pairs;
  const maximum = useMemo(() => {
    let high = 1;
    for (let index = 1; index < data.length; index += 2) high = Math.max(high, Number(data[index]));
    return high;
  }, [data]);
  const rows = pairs.shape[0];
  const pages = Math.ceil(rows / PAGE_SIZE);
  const current = Math.min(page, pages - 1);
  const start = current * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, rows);
  return (
    <figure aria-label={title} className="space-y-2 px-3 pb-3">
      {pages > 1 && (
        <SliderElement
          label="Value page"
          min={1}
          max={pages}
          value={current + 1}
          onValueChange={(value) => setPage(value - 1)}
        />
      )}
      <ul className="space-y-1">
        {Array.from({ length: end - start }, (_, offset) => {
          const index = start + offset;
          const value = String(data[index * 2]);
          const count = data[index * 2 + 1];
          return (
            <li
              key={index}
              className="grid grid-cols-[minmax(2rem,30%)_1fr_auto] items-center gap-2 font-mono text-2xs"
            >
              <span className="truncate" title={value}>
                {value}
              </span>
              <span aria-hidden="true" className="bg-muted h-2 overflow-hidden rounded-sm">
                <span
                  className="block h-full rounded-sm bg-primary/75"
                  style={{ width: `${(100 * Number(count)) / maximum}%` }}
                />
              </span>
              <span className="text-muted-foreground tabular-nums">{count.toLocaleString()}</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
