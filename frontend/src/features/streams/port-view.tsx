import { useContext, useState, type ReactNode } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useBackend } from "@/api/backend-context";
import { useViewSettings } from "@/api/hooks";
import { isArrayValue, type NodeDescriptor } from "@/api/protocol";
import { viewKey, type ViewSettings } from "@/api/template";
import { parseTransformStepPort } from "@/api/transform-step-port";
import type { ViewDefinition } from "../nodes/definition";
import { ColorElement, IntervalElement, SelectElement, SliderElement, TextElement } from "../nodes/elements";
import { ArraySliceControls } from "../nodes/array-slice-controls";
import { arraySlice } from "./array-slice";
import { seriesColor } from "./canvas-renderer";
import { MapStreamScope, mapStreamPort } from "./map-stream-scope";
import { portViewMode, SERIES_PER_PAGE } from "./port-view-mode";
import { StreamCanvas } from "./stream-canvas";
import { ArrayLineCanvas } from "./array-line-canvas";
import { OfflineFrameDataContext, OfflinePortDataContext, OfflineTimelineContext } from "./offline-port-data";
import { OfflineFrameCanvas } from "./offline-frame-canvas";
import { CountBars } from "./count-bars";
import { SegmentedArrayView } from "./segmented-array-view";
import { LiveRankedPairs, RankedPairs } from "./ranked-pairs";
import { OfflineRgbTimeline } from "./offline-rgb-timeline";
import { OfflineSequenceGrid } from "./offline-sequence-grid";

const scalarFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 8 });

export function PortView({
  node,
  port,
  metadata,
  initiallyOpen = false,
  header,
}: {
  node: NodeDescriptor;
  port: NodeDescriptor["ports"][number];
  metadata?: ViewDefinition;
  initiallyOpen?: boolean;
  header?: (toggle: ReactNode, shape?: number[]) => ReactNode;
}) {
  const backend = useBackend();
  const offline = backend.workspace === "offline";
  const stage = parseTransformStepPort(port.name);
  const output = stage?.output ?? port.name;
  const steps = node.transforms?.[output] ?? node.transformGroups?.find(({ id }) => id === output)?.steps;
  const step = stage ? steps?.[stage.index] : steps?.at(-1);
  const rankedAxis =
    step?.kind === "argmin" || step?.kind === "argmax" || step?.kind === "argsort" ? (step.axis ?? -1) : undefined;
  const scope = useContext(MapStreamScope);
  const owner = scope?.mapper ?? node.id;
  const streamPort = mapStreamPort(scope, node.id, port.name);
  const offlinePorts = useContext(OfflinePortDataContext)[owner];
  const offlineData = offlinePorts?.[streamPort];
  const frameData = useContext(OfflineFrameDataContext)[owner]?.[streamPort];
  const framePreview =
    frameData && isArrayValue(frameData.value) ? { ...frameData, value: frameData.value } : undefined;
  const timeline = useContext(OfflineTimelineContext);
  const timing = timeline?.timing?.[owner]?.[streamPort];
  const offlineSeries = isArrayValue(offlineData) && offlineData.shape.length <= 2 ? offlineData : undefined;
  const scalar =
    offlineSeries?.shape.length === 1 && offlineSeries.data.length === 1 ? offlineSeries.data[0] : undefined;
  const originalKind = metadata?.kind ?? "bars";
  const rgbTimeline = offline && originalKind === "rgb-timeline";
  const sequenceGrid = offline && originalKind === "sequence-grid";
  const clusterScatter = offline && originalKind === "cluster-scatter";
  const grid = sequenceGrid && metadata?.status ? offlinePorts?.[metadata.status] : undefined;
  const key = scope ? JSON.stringify([node.id, originalKind, port.name]) : viewKey(originalKind, port.name);
  const settings = useViewSettings(owner, key);
  const setSettings = (changes: Partial<ViewSettings>) => backend.setViewSettings(owner, key, changes);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(false);
  const shape = framePreview?.value.shape.slice(1) ?? offlineSeries?.shape ?? port.shape;
  const framedLine = offline && framePreview && shape.length === 1 && metadata?.kind !== "waveform";
  const { kind, switchable, series } =
    rankedAxis !== undefined
      ? { kind: "bars" as const, switchable: false, series: 1 }
      : rgbTimeline ||
          sequenceGrid ||
          clusterScatter ||
          originalKind === "count-bars" ||
          originalKind === "segmented-array"
        ? { kind: originalKind, switchable: false, series: 1 }
        : offline && framePreview
          ? {
              kind:
                metadata?.kind === "waveform"
                  ? ("waveform" as const)
                  : framedLine && settings.mode === "lines"
                    ? ("history" as const)
                    : ("bars" as const),
              switchable: Boolean(framedLine),
              series: 1,
            }
          : offline && (shape.length === 1 || offlineSeries)
            ? { kind: "history" as const, switchable: false, series: shape.length === 2 ? shape[0] : 1 }
            : portViewMode(shape, metadata, settings.mode);
  const view: ViewDefinition = { ...metadata, kind, data: port.name };
  const pageSize = offline ? 8 : SERIES_PER_PAGE;
  const pageCount = Math.ceil(series / pageSize);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const seriesOffset = currentPage * pageSize;
  const rows = Math.min(pageSize, series - seriesOffset);
  const open = settings.open ?? initiallyOpen;
  const title = settings.title ?? metadata?.label ?? port.displayName ?? port.name;
  const range = settings.range ?? [kind === "waveform" ? -1 : 0, 1];
  const dimensions = kind === "scatter" ? (shape.at(-1) ?? 0) : 0;
  const legend = !framePreview && scalar === undefined && (kind === "history" || series > 1);
  const expanded = settings.expanded ?? true;
  const plotSettings = switchable && settings.slice ? { ...settings, slice: undefined } : settings;
  const slice = kind === "bars" && rankedAxis === undefined ? arraySlice(shape, plotSettings.slice) : null;
  const toggle = (
    <IconButton
      label={`${open ? "Hide" : "Show"} data view for ${title}`}
      variant={open ? "default" : "ghost"}
      size="inline"
      className="nodrag nopan shrink-0"
      aria-expanded={open}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setSettings({ open: !open });
      }}
    >
      <ChartNoAxesCombined />
    </IconButton>
  );
  return (
    <>
      {header ? header(toggle, sequenceGrid ? offlineSeries?.shape : shape) : toggle}
      {open && (
        <div className="nodrag nopan space-y-2 pt-1">
          {switchable && (
            <SelectElement
              label="Chart"
              value={view.kind === "meter" || view.kind === "history" ? "lines" : "bars"}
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
            {expanded &&
              offline &&
              (metadata?.kind === "segmented-array" ? (
                <SegmentedArrayView nodeId={owner} port={streamPort} title={title} settings={settings} />
              ) : clusterScatter ? (
                framePreview?.value.shape[0] ? (
                  <StreamCanvas
                    nodeId={node.id}
                    view={view}
                    settings={plotSettings}
                    title={title}
                    dimensions={3}
                    seriesCount={1}
                    seriesOffset={0}
                    offlinePoints={framePreview.value}
                    playbackClock={timeline?.clock}
                    playbackTiming={timing}
                  />
                ) : (
                  <p className="px-3 py-2 text-xs text-muted-foreground">Run analysis to view the 3D clusters.</p>
                )
              ) : sequenceGrid ? (
                isArrayValue(offlineData) && isArrayValue(grid) ? (
                  offlineData.shape[0] ? (
                    <OfflineSequenceGrid
                      value={offlineData}
                      frames={Number(grid.data[0])}
                      hopMs={Number(grid.data[1])}
                      title={title}
                      clock={timeline?.clock}
                    />
                  ) : (
                    <p className="px-3 py-2 text-xs text-muted-foreground">No recurring patterns at this cutoff.</p>
                  )
                ) : (
                  <p className="px-3 py-2 text-xs text-muted-foreground">Run analysis to find recurring patterns.</p>
                )
              ) : rgbTimeline ? (
                framePreview ? (
                  <OfflineRgbTimeline preview={framePreview} title={title} clock={timeline?.clock} timing={timing} />
                ) : (
                  <p className="px-3 py-2 text-xs text-muted-foreground">Run analysis to view the track colors.</p>
                )
              ) : framePreview ? (
                <OfflineFrameCanvas
                  preview={framePreview}
                  title={title}
                  view={view}
                  settings={settings}
                  clock={timeline?.clock}
                  timing={timing}
                />
              ) : isArrayValue(offlineData) && offlineData.data.length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">No values in this output.</p>
              ) : rankedAxis !== undefined && offlineSeries ? (
                <RankedPairs pairs={offlineSeries} axis={0} title={title} />
              ) : kind === "count-bars" && offlineSeries?.shape[1] === 2 ? (
                <CountBars title={title} pairs={offlineSeries} />
              ) : typeof offlineData === "string" || scalar !== undefined ? (
                <output aria-label={title} className="block px-3 pb-2 font-mono text-sm">
                  {typeof offlineData === "string" ? offlineData || "—" : scalarFormat.format(scalar!)}
                </output>
              ) : offlineSeries ? (
                <ArrayLineCanvas
                  value={offlineSeries}
                  title={title}
                  settings={settings}
                  clock={timeline?.clock}
                  timing={timing}
                  seriesOffset={seriesOffset}
                  seriesCount={rows}
                />
              ) : (
                <p className="px-3 py-2 text-xs text-muted-foreground">Run analysis to view the track data.</p>
              ))}
            {expanded && !offline && rankedAxis !== undefined && (
              <LiveRankedPairs nodeId={owner} port={streamPort} axis={rankedAxis} title={title} />
            )}
            {expanded && !offline && rankedAxis === undefined && (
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
                {rankedAxis === undefined &&
                  !sequenceGrid &&
                  !rgbTimeline &&
                  view.kind !== "color" &&
                  view.kind !== "count-bars" &&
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
    </>
  );
}
