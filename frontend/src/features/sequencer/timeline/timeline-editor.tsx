import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TimelineScale } from "../models/timeline-scale";
import { showDuration, trackOffsets } from "../models/schedule";
import { useSequencerEditor, useShowProject } from "../sequencer-context";
import { TimelineNavigation } from "./timeline-navigation";
import { TimelineRuler } from "./timeline-ruler";
import { TimelinePlayhead } from "./timeline-playhead";
import { useTimelineZoom } from "./use-timeline-zoom";
import { useTimelineShortcuts } from "./use-timeline-shortcuts";
import { MusicTimelineRow } from "./music-timeline-row";

export function TimelineEditor() {
  const project = useShowProject(),
    editor = useSequencerEditor();
  const viewport = useRef<HTMLDivElement>(null),
    pending = useRef(0);
  const label = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 1000, sidebar: 240 }),
    [error, report] = useState("");
  const ready = project !== null;
  const scale = useMemo(() => new TimelineScale(editor.zoom), [editor.zoom]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const update = () =>
      setView({ left: element.scrollLeft, width: element.clientWidth, sidebar: label.current?.offsetWidth ?? 240 });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    if (label.current) observer.observe(label.current);
    update();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(pending.current);
    };
  }, [ready]);
  const fit = useTimelineZoom(viewport, ready, editor.zoom, editor.setZoom, view.sidebar);
  const shortcuts = useTimelineShortcuts(viewport, scale, report);
  if (!project)
    return (
      <p role="status" className="p-4 text-xs">
        Loading show…
      </p>
    );
  const duration = showDuration(project),
    width = Math.max(view.width - view.sidebar, scale.x(Math.max(30_000, duration)));
  const roomId = project.rooms.find((room) => room.id === editor.roomId)?.id ?? project.rooms[0]?.id ?? "";
  return (
    <section aria-label="Music template timeline" className="flex min-h-48 flex-1 flex-col overflow-hidden">
      <TimelineNavigation fit={() => fit(duration)} />
      <div
        ref={viewport}
        tabIndex={0}
        aria-label="Timeline editing area"
        {...shortcuts}
        data-timeline-scroll
        className="min-h-0 flex-1 overflow-auto"
        onScroll={() => {
          cancelAnimationFrame(pending.current);
          pending.current = requestAnimationFrame(() => {
            const element = viewport.current;
            if (element)
              setView({
                left: element.scrollLeft,
                width: element.clientWidth,
                sidebar: label.current?.offsetWidth ?? 240,
              });
          });
        }}
      >
        <div className="relative min-h-full" style={{ width: `calc(var(--sequencer-sidebar-width) + ${width}px)` }}>
          <div className="sticky top-0 z-30 grid" style={{ gridTemplateColumns: "var(--sequencer-sidebar-width) 1fr" }}>
            <div
              ref={label}
              data-music-label
              className="sticky left-0 z-30 flex items-center border-r border-b border-border bg-card px-3 text-xs text-muted-foreground"
            >
              Music
            </div>
            <TimelineRuler scale={scale} duration={duration} left={view.left} width={view.width} />
          </div>
          {trackOffsets(project.tracks).map(({ track, offset }, index) => (
            <MusicTimelineRow
              key={track.id}
              project={project}
              track={track}
              index={index}
              offset={offset}
              roomId={roomId}
              scale={scale}
              report={report}
            />
          ))}
          <TimelinePlayhead scale={scale} />
          {!project.tracks.length && (
            <p className="p-6 text-xs text-muted-foreground">Import playlist music to build the timeline.</p>
          )}
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="text-destructive flex items-center justify-between border-t border-border p-2 text-xs"
        >
          {error}
          <Button variant="ghost" size="sm" onClick={() => report("")}>
            Dismiss
          </Button>
        </div>
      )}
    </section>
  );
}
