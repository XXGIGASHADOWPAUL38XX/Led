import { useContext } from "react";
import { isArrayValue } from "@/api/protocol";
import type { ViewSettings } from "@/api/template";
import { ArrayLineCanvas } from "./array-line-canvas";
import { OfflineSegmentDataContext, OfflineTimelineContext } from "./offline-port-data";

export function SegmentedArrayView({
  nodeId,
  port,
  title,
  settings,
}: {
  nodeId: string;
  port: string;
  title: string;
  settings: ViewSettings;
}) {
  const preview = useContext(OfflineSegmentDataContext)[nodeId];
  const timeline = useContext(OfflineTimelineContext);
  if (!preview || !isArrayValue(preview.value) || !isArrayValue(preview.boundaries))
    return <p className="px-3 py-2 text-xs text-muted-foreground">Run analysis to view the segments.</p>;
  if (!preview.value.data.length)
    return <p className="px-3 py-2 text-xs text-muted-foreground">No values in this signal.</p>;
  const timing = timeline?.timing[nodeId]?.[port];
  return (
    <ArrayLineCanvas
      value={preview.value}
      title={title}
      settings={settings}
      clock={timeline?.clock}
      timing={timing}
      seriesOffset={0}
      seriesCount={preview.value.shape.length === 2 ? preview.value.shape[0] : 1}
      segments={{ boundaries: preview.boundaries.data, count: preview.count, stride: preview.stride }}
    />
  );
}
