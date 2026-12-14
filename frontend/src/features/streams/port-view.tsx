import { useContext, useState } from "react";
import { Button } from "@/components/ui/button";
import { useBackend } from "@/api/backend-context";
import { useViewSettings } from "@/api/hooks";
import type { NodeDescriptor } from "@/api/protocol";
import { viewKey, type ViewSettings } from "@/api/template";
import type { ViewDefinition } from "../nodes/definition";
import { ColorElement, IntervalElement, SelectElement, SliderElement, TextElement } from "../nodes/elements";
import { ArraySliceControls } from "../nodes/array-slice-controls";
import { arraySlice } from "./array-slice";
import { seriesColor } from "./canvas-renderer";
import { MapStreamScope } from "./map-stream-scope";
import { portViewMode, SERIES_PER_PAGE } from "./port-view-mode";
import { StreamCanvas } from "./stream-canvas";

export function PortView({
  node,
  port,
  metadata,
  initiallyOpen = false,
}: {
  node: NodeDescriptor;
  port: NodeDescriptor["ports"][number];
  metadata?: ViewDefinition;
  initiallyOpen?: boolean;
}) {
  const backend = useBackend();
  const scope = useContext(MapStreamScope);
  const owner = scope?.mapper ?? node.id;
  const originalKind = metadata?.kind ?? "bars";
  const key = scope ? JSON.stringify([node.id, originalKind, port.name]) : viewKey(originalKind, port.name);
  const settings = useViewSettings(owner, key);
  const setSettings = (changes: Partial<ViewSettings>) => backend.setViewSettings(owner, key, changes);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(false);
  const { shape } = port;
  const { kind, switchable, series } = portViewMode(shape, metadata, settings.mode);
  const view: ViewDefinition = { ...metadata, kind, data: port.name };
  const pageCount = Math.ceil(series / SERIES_PER_PAGE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const seriesOffset = currentPage * SERIES_PER_PAGE;
  const rows = Math.min(SERIES_PER_PAGE, series - seriesOffset);
  const open = settings.open ?? initiallyOpen;
  const title = settings.title ?? metadata?.label ?? port.displayName ?? port.name;
  const range = settings.range ?? [kind === "waveform" ? -1 : 0, 1];
  const dimensions = kind === "scatter" ? (shape.at(-1) ?? 0) : 0;
  const legend = kind === "history" || series > 1;
  const expanded = settings.expanded ?? true;
  const plotSettings = switchable && settings.slice ? { ...settings, slice: undefined } : settings;
  const slice = kind === "bars" ? arraySlice(shape, plotSettings.slice) : null;
  return (
    <div className="nodrag nopan space-y-2">
      <Button variant="link" size="inline" aria-expanded={open} onClick={() => setSettings({ open: !open })}>
        {open ? "Hide view" : "Show view"}
      </Button>
      {open && (
        <div className="space-y-2">
          {switchable && (
            <SelectElement
              label="Chart"
              value={view.kind === "meter" ? "lines" : "bars"}
              options={[
                { value: "lines", label: "Lines" },
                { value: "bars", label: "Bars" },
              ]}
              onValueChange={(mode) => setSettings({ mode: mode === "lines" ? "lines" : "bars" })}
            />
          )}
          {pageCount > 1 && (
            <SliderElement
              label="Channel page"
              value={currentPage + 1}
              min={1}
              max={pageCount}
              onValueChange={(page) => setPage(page - 1)}
            />
          )}
          <details
            open={expanded}
            onToggle={(event) => {
              if (event.currentTarget.open !== expanded) setSettings({ expanded: event.currentTarget.open });
            }}
            className="overflow-hidden rounded-lg border border-border bg-black/20"
          >
            <summary className="cursor-pointer px-3 py-2 text-2xs text-zinc-400">{title}</summary>
            {expanded && slice && !switchable && shape.length > 1 && slice.length > 0 && (
              <ArraySliceControls
                shape={shape}
                axis={slice.axis}
                indices={slice.indices}
                onChange={(slice) => setSettings({ slice })}
              />
            )}
            {expanded && (
              <StreamCanvas
                key={JSON.stringify([node.id, view.kind, view.data, view.status, shape, seriesOffset, scope?.slice])}
                nodeId={node.id}
                view={view}
                settings={plotSettings}
                title={title}
                clusteringAxes={view.kind === "clustering" ? shape[0] : undefined}
                dimensions={dimensions}
                seriesCount={rows}
                seriesOffset={seriesOffset}
              />
            )}
            {expanded && slice && (
              <div className="flex justify-between px-3 pb-2 font-mono text-[9px] text-muted-foreground">
                <span>
                  {view.xMinField ? Number(node.elements.find((field) => field.name === view.xMinField)?.value) : 0}{" "}
                  {view.unit}
                </span>
                <span>
                  {view.xMaxField
                    ? Number(node.elements.find((field) => field.name === view.xMaxField)?.value)
                    : Math.max(0, slice.length - 1)}{" "}
                  {view.unit}
                </span>
              </div>
            )}
          </details>
          {legend && (
            <div aria-label="Chart legend" className="flex flex-wrap gap-2 px-1">
              {Array.from({ length: rows }, (_, row) => {
                const channel = seriesOffset + row,
                  id = String(channel),
                  hidden = settings.hiddenSeries ?? [];
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={!hidden.includes(id)}
                    className="text-2xs"
                    style={{ color: seriesColor(settings, channel), opacity: hidden.includes(id) ? 0.4 : 1 }}
                    onClick={() =>
                      setSettings({
                        hiddenSeries: hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id],
                      })
                    }
                  >
                    {view.series?.[channel] ?? `Channel ${channel + 1}`}
                  </button>
                );
              })}
            </div>
          )}
          <details
            open={editing}
            className="px-1 text-2xs text-muted-foreground"
            onToggle={(event) => setEditing(event.currentTarget.open)}
          >
            <summary className="cursor-pointer">Display settings</summary>
            {editing && (
              <div className="mt-2 space-y-2">
                <TextElement label="Title" value={title} onValueChange={(title) => setSettings({ title })} />
                {(view.kind === "meter" || view.kind === "scatter") && (
                  <SliderElement
                    label={view.kind === "scatter" ? "Trail samples" : "History samples"}
                    value={settings.historyLength ?? 100}
                    onValueChange={(historyLength) => setSettings({ historyLength })}
                    min={10}
                    max={1000}
                  />
                )}
                {legend &&
                  Array.from({ length: rows }, (_, row) => {
                    const channel = seriesOffset + row;
                    return (
                      <ColorElement
                        key={channel}
                        label={view.series?.[channel] ?? `Line ${channel + 1}`}
                        value={settings.lineColors?.[channel] ?? [167, 139, 250]}
                        onValueChange={(color) =>
                          setSettings({ lineColors: { ...settings.lineColors, [channel]: color } })
                        }
                      />
                    );
                  })}
                {dimensions > 3 &&
                  Array.from({ length: dimensions }, (_, index) => (
                    <IntervalElement
                      key={index}
                      label={`Dimension ${index + 1}`}
                      value={settings.axisRanges?.[String(index)] ?? range}
                      min={-1000000}
                      max={1000000}
                      ordered={false}
                      onValueChange={(interval) => {
                        if (interval[0] !== interval[1])
                          setSettings({ axisRanges: { ...settings.axisRanges, [index]: interval } });
                      }}
                    />
                  ))}
                {view.kind !== "color" &&
                  view.kind !== "trigger" &&
                  view.kind !== "clustering" &&
                  view.kind !== "angle" && (
                    <>
                      {dimensions <= 3 && (
                        <IntervalElement
                          label={
                            view.kind === "scatter" ? (dimensions === 3 ? "X / Y / Z range" : "X / Y range") : "Y range"
                          }
                          value={[range[0], range[1]]}
                          min={-10000}
                          max={10000}
                          onValueChange={([low, high]) => {
                            if (low < high) setSettings({ range: [low, high] });
                          }}
                        />
                      )}
                      <Button variant="link" size="inline" onClick={() => setSettings({ range: null, axisRanges: {} })}>
                        Auto range
                      </Button>
                    </>
                  )}
              </div>
            )}
          </details>
        </div>
      )}
    </div>
  );
}
