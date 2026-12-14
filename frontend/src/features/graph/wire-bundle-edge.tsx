import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";

export type WireBundle = Edge<{
  signals: string[];
  expand: () => void;
}>;

export function WireBundleEdge({ id, data, style, ...position }: EdgeProps<WireBundle>) {
  const [path, x, y] = getBezierPath(position);
  if (!data) return null;
  const label = `${data.signals.length} signals`;
  return (
    <>
      <BaseEdge id={id} path={path} style={{ ...style, strokeWidth: 3 }} />
      <EdgeLabelRenderer>
        <button
          type="button"
          className="nodrag nopan pointer-events-auto absolute rounded-md border border-primary/40 bg-card px-2 py-1 text-xs text-primary hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
          style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`, opacity: style?.opacity }}
          title={data.signals.join("\n")}
          aria-label={`Expand ${label}: ${data.signals.join("; ")}`}
          onClick={(event) => {
            event.stopPropagation();
            data.expand();
          }}
        >
          {label}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}
