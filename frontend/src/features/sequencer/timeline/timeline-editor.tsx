import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { TimelineScale } from "../models/timeline-scale";
import { showDuration, trackOffsets } from "../models/schedule";
import { useSequencerEditor, useShowProject } from "../sequencer-context";
import { TimelineNavigation } from "./timeline-navigation";
import { TimelineRuler } from "./timeline-ruler";
import { TimelinePlayhead, type PlayheadHandle } from "./timeline-playhead";
import { useTimelineZoom } from "./use-timeline-zoom";
import { useTimelineShortcuts } from "./use-timeline-shortcuts";
import { MusicTimelineRow } from "./music-timeline-row";
import { TimelineScrollRail } from "./timeline-scroll-rail";

export function TimelineEditor() {
  const project = useShowProject(),
    editor = useSequencerEditor();
  const viewport = useRef<HTMLDivElement>(null),
    pending = useRef(0);
  const label = useRef<HTMLDivElement>(null),
    content = useRef<HTMLDivElement>(null),
    playhead = useRef<PlayheadHandle>(null);
  const [view, setView] = useState({ left: 0, width: 1000, sidebar: 240, top: 0, height: 0, scrollHeight: 0 }),
    [error, report] = useState("");
  const ready = project !== null;
  const scale = useMemo(() => new TimelineScale(editor.zoom), [editor.zoom]);
  const updateView = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    setView({
      left: element.scrollLeft,
      width: element.clientWidth,
      sidebar: label.current?.offsetWidth ?? 240,
      top: element.scrollTop,
      height: element.clientHeight,
      scrollHeight: element.scrollHeight,
    });
  }, []);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(updateView);
    observer.observe(element);
    if (content.current) observer.observe(content.current);
    if (label.current) observer.observe(label.current);
    updateView();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(pending.current);
    };
  }, [ready, updateView]);
  const { fit, rowHeight } = useTimelineZoom(viewport, label, ready, editor.zoom, editor.setZoom, view.sidebar);
  const shortcuts = useTimelineShortcuts(viewport, scale, report);
  if (!project)
    return (
      <p role="status" className="p-4 text-xs">
        Loading show…
      </p>
    );
  const duration = showDuration(project),
    laneWidth = Math.max(0, view.width - view.sidebar),
    width = Math.max(laneWidth, scale.x(Math.max(30_000, duration)));
  const roomId = project.rooms.find((room) => room.id === editor.roomId)?.id ?? project.rooms[0]?.id ?? "";
  return (
    <section aria-label="Music template timeline" className="flex min-h-48 flex-1 flex-col overflow-hidden">
      <TimelineNavigation fit={() => fit(duration)} />
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={viewport}
          tabIndex={0}
          aria-label="Timeline editing area"
          style={{ "--timeline-row-height": `${rowHeight}px` } as CSSProperties}
          {...shortcuts}
          data-timeline-scroll
          className="min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
          onScroll={() => {
            cancelAnimationFrame(pending.current);
            pending.current = requestAnimationFrame(updateView);
          }}
        >
          <div
            ref={content}
            className="relative min-h-full"
            style={{ width: `calc(var(--sequencer-sidebar-width) + ${width}px)` }}
          >
            <div
              className="sticky top-0 z-30 grid"
              style={{ gridTemplateColumns: "var(--sequencer-sidebar-width) 1fr" }}
            >
              <div
                ref={label}
                data-music-label
                title="Wheel to zoom track rows · Shift-wheel to scroll"
                className="sticky left-0 z-30 flex items-center border-r border-b border-white/[0.08] bg-card px-4 text-2xs font-medium text-foreground/60"
              >
                Music
              </div>
              <TimelineRuler
                scale={scale}
                duration={duration}
                left={view.left}
                width={laneWidth}
                onScrub={(position) => playhead.current?.preview(position)}
              />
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
                viewportLeft={view.left}
                viewportWidth={laneWidth}
                report={report}
              />
            ))}
            {!project.tracks.length && (
              <p className="p-6 text-xs text-muted-foreground">Import playlist music to build the timeline.</p>
            )}
          </div>
        </div>
        {duration > 0 && (
          <TimelinePlayhead
            ref={playhead}
            scale={scale}
            scrollLeft={view.left}
            sidebar={view.sidebar}
            width={laneWidth}
          />
        )}
        <TimelineScrollRail viewport={viewport} view={view} />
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
