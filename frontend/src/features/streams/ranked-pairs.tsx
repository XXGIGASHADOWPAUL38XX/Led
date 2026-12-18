import { useArray } from "@/api/hooks";
import type { ArrayValue } from "@/api/protocol";

const ROW_LIMIT = 12;

export function RankedPairs({ pairs, axis, title }: { pairs: ArrayValue; axis: number; title: string }) {
  const rank = pairs.shape.length - 1;
  const dimension = axis < 0 ? axis + rank : axis;
  const rows = Math.min(ROW_LIMIT, pairs.shape[dimension] ?? 0);
  if (!pairs.data.length || !rows) return <p className="px-3 py-2 text-xs text-muted-foreground">No ranked values.</p>;
  const stride = pairs.shape.slice(dimension + 1).reduce((size, length) => size * length, 1);
  return (
    <div className="px-3 pb-2 text-2xs">
      <table aria-label={title} className="w-full table-fixed text-left">
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col">Index</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {Array.from({ length: rows }, (_, row) => {
            const index = String(pairs.data[row * stride]);
            const value = String(pairs.data[row * stride + 1]);
            return (
              <tr key={row}>
                <td className="truncate" title={index}>
                  {index}
                </td>
                <td className="truncate" title={value}>
                  {value}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows === ROW_LIMIT && <p className="text-muted-foreground">First {ROW_LIMIT} rows</p>}
    </div>
  );
}

export function LiveRankedPairs({
  nodeId,
  port,
  axis,
  title,
}: {
  nodeId: string;
  port: string;
  axis: number;
  title: string;
}) {
  const pairs = useArray(nodeId, port);
  return pairs ? (
    <RankedPairs pairs={pairs} axis={axis} title={title} />
  ) : (
    <p className="px-3 py-2 text-xs text-muted-foreground">Waiting for ranked values…</p>
  );
}
