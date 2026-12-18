import { sliderZoom, zoomSlider } from "../models/timeline-scale";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { useSequencerEditor } from "../sequencer-context";

export function TimelineNavigation({ fit }: { fit: () => void }) {
  const { zoom, setZoom } = useSequencerEditor();
  return (
    <div className="flex h-10 items-center gap-3 border-b border-white/[0.08] bg-card/60 px-4">
      <span className="text-xs font-semibold">Timeline</span>
      <p className="hidden flex-1 text-2xs text-foreground/45 md:block">
        Drag to move · ⌘/Ctrl-drag copies · Wheel/pinch zooms · Shift-wheel pans
      </p>
      <Button variant="outline" size="sm" className="ml-auto bg-card text-2xs" onClick={fit}>
        Fit
      </Button>
      <div className="w-24">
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
