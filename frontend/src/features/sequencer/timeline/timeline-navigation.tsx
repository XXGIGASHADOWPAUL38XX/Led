import { sliderZoom, zoomSlider } from "../models/timeline-scale";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { useSequencerEditor } from "../sequencer-context";

export function TimelineNavigation({ fit }: { fit: () => void }) {
  const { zoom, setZoom } = useSequencerEditor();
  return (
    <div className="flex h-10 items-center gap-3 border-b border-border bg-card px-3">
      <span className="text-xs font-medium">Timeline</span>
      <p className="hidden flex-1 text-2xs text-muted-foreground sm:block">
        Drag to move · ⌘/Ctrl-drag copies · Wheel/pinch zooms · Shift-wheel pans
      </p>
      <Button variant="ghost" size="sm" onClick={fit}>
        Fit
      </Button>
      <div className="w-28">
        <Slider
          data-timeline-zoom
          thumbs={[{ "aria-label": "Timeline zoom", "aria-valuetext": `${zoom.toFixed(2)} pixels per second` }]}
          min={0}
          max={1}
          step={0.001}
          value={[zoomSlider(zoom)]}
          onValueChange={([zoom]) => setZoom(sliderZoom(zoom))}
        />
      </div>
    </div>
  );
}
