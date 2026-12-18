import { useEffect, useRef, type CSSProperties, type RefObject } from "react";

type View = { top: number; height: number; scrollHeight: number };

export function TimelineScrollRail({ viewport, view }: { viewport: RefObject<HTMLDivElement | null>; view: View }) {
  const rail = useRef<HTMLDivElement>(null);
  const max = Math.max(0, view.scrollHeight - view.height);
  const trackHeight = Math.max(0, view.height - 8);
  const thumbHeight = Math.min(trackHeight, Math.max(18, (trackHeight * view.height) / Math.max(1, view.scrollHeight)));

  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      const timeline = viewport.current;
      if (!timeline || event.deltaY === 0) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? timeline.clientHeight : 1;
      timeline.scrollBy({ top: event.deltaY * unit });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [viewport]);

  return (
    <div ref={rail} className="relative w-8 shrink-0 border-l border-white/[0.08] bg-card/60" title="Scroll tracks">
      <input
        aria-label="Scroll tracks vertically"
        type="range"
        min={0}
        max={max || 1}
        value={Math.min(max, Math.round(view.top))}
        disabled={!max}
        onChange={(event) => viewport.current?.scrollTo({ top: event.currentTarget.valueAsNumber })}
        onKeyDown={(event) => {
          const timeline = viewport.current;
          if (!timeline) return;
          const direction = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!direction) return;
          event.preventDefault();
          timeline.scrollBy({ top: direction * 40 });
        }}
        style={{ "--timeline-scroll-thumb": `${thumbHeight}px` } as CSSProperties}
        className="absolute top-1 left-1/2 h-[calc(100%-0.5rem)] w-5 -translate-x-1/2 cursor-ns-resize appearance-none rounded-full bg-white/5 [direction:ltr] [writing-mode:vertical-lr] focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-40 [&::-moz-range-thumb]:h-[var(--timeline-scroll-thumb)] [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground/30 [&::-webkit-slider-thumb]:h-[var(--timeline-scroll-thumb)] [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground/30"
      />
    </div>
  );
}
