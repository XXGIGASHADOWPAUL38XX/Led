import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { clampZoom } from "../models/timeline-scale";

/** Wheel zoom anchors the pointer in the timeline lane or the Music column. */
export function useTimelineZoom(
  viewport: RefObject<HTMLDivElement | null>,
  musicHeader: RefObject<HTMLDivElement | null>,
  ready: boolean,
  zoom: number,
  setZoom: (zoom: number) => void,
  sidebar: number,
) {
  const current = useRef(zoom),
    previous = useRef(zoom);
  const anchor = useRef<{ time: number; pixel: number } | null>(null);
  const [rowHeight, setRowHeight] = useState(76);
  const currentHeight = useRef(rowHeight);
  const committedHeight = useRef(rowHeight);
  const rowAnchor = useRef<{ row: number; pixel: number } | null>(null);

  useLayoutEffect(() => {
    const element = viewport.current;
    const point = rowAnchor.current;
    if (element && point) element.scrollTo({ top: Math.max(0, point.row * rowHeight - point.pixel) });
    currentHeight.current = rowHeight;
    committedHeight.current = rowHeight;
    rowAnchor.current = null;
  }, [viewport, rowHeight]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (element && previous.current !== zoom) {
      const pixel = Math.max(0, element.clientWidth - sidebar) / 2;
      const point = anchor.current ?? { time: ((element.scrollLeft + pixel) * 1000) / previous.current, pixel };
      element.scrollTo({ left: Math.max(0, (point.time * zoom) / 1000 - point.pixel) });
    }
    current.current = zoom;
    previous.current = zoom;
    anchor.current = null;
  }, [viewport, zoom, sidebar]);
  useEffect(() => {
    const element = viewport.current;
    if (!ready || !element) return;
    const wheel = (event: WheelEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input,textarea,[role=slider]:not([data-timeline-ruler])")) return;
      const overMusic = target.closest("[data-music-label]") !== null;
      if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        const distance = event.deltaY + event.deltaX;
        element.scrollBy(overMusic ? { top: distance } : { left: distance });
        return;
      }
      if (!event.ctrlKey && !event.metaKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      if (event.deltaY === 0) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1);
      const factor = Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.004);
      if (overMusic) {
        const next = Math.max(48, Math.min(192, currentHeight.current * factor));
        if (next === currentHeight.current) return;
        const pixel = Math.max(
          0,
          event.clientY - element.getBoundingClientRect().top - (musicHeader.current?.offsetHeight ?? 0),
        );
        rowAnchor.current = { row: (element.scrollTop + pixel) / committedHeight.current, pixel };
        currentHeight.current = next;
        setRowHeight(next);
        return;
      }
      const next = clampZoom(current.current * factor);
      const pixel = Math.max(0, event.clientX - element.getBoundingClientRect().left - sidebar);
      anchor.current = { time: ((element.scrollLeft + pixel) * 1000) / previous.current, pixel };
      current.current = next;
      setZoom(next);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [viewport, musicHeader, ready, setZoom, sidebar]);
  const fit = (duration: number) => {
    const element = viewport.current;
    if (!element) return;
    anchor.current = { time: 0, pixel: 0 };
    element.scrollTo({ left: 0 });
    setZoom(clampZoom((Math.max(1, element.clientWidth - sidebar - 16) * 1000) / Math.max(30_000, duration)));
  };
  return { fit, rowHeight };
}
