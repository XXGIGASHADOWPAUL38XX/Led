import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { clampZoom } from "../models/timeline-scale";

/** Wheel/pinch zoom keeps the time under the pointer fixed; slider zoom keeps the viewport centre fixed. */
export function useTimelineZoom(
  viewport: RefObject<HTMLDivElement | null>,
  ready: boolean,
  zoom: number,
  setZoom: (zoom: number) => void,
  sidebar: number,
) {
  const current = useRef(zoom),
    previous = useRef(zoom);
  const anchor = useRef<{ time: number; pixel: number } | null>(null);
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
      if (target.closest("input,textarea,[role=slider]")) return;
      if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        element.scrollBy({ left: event.deltaY + event.deltaX });
        return;
      }
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        (Math.abs(event.deltaX) > Math.abs(event.deltaY) || target.closest("[data-music-label]"))
      )
        return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1);
      const next = clampZoom(current.current * Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.004));
      const pixel = Math.max(0, event.clientX - element.getBoundingClientRect().left - sidebar);
      anchor.current = { time: ((element.scrollLeft + pixel) * 1000) / previous.current, pixel };
      current.current = next;
      setZoom(next);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [viewport, ready, setZoom, sidebar]);
  return (duration: number) => {
    const element = viewport.current;
    if (!element) return;
    anchor.current = { time: 0, pixel: 0 };
    element.scrollTo({ left: 0 });
    setZoom(clampZoom((Math.max(1, element.clientWidth - sidebar - 16) * 1000) / Math.max(30_000, duration)));
  };
}
