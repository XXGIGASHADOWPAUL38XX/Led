export const MIN_TIMELINE_ZOOM = 0.01;
export const MAX_TIMELINE_ZOOM = 100;
export const DEFAULT_TIMELINE_ZOOM = 2;
export const clampZoom = (zoom: number) => Math.max(MIN_TIMELINE_ZOOM, Math.min(MAX_TIMELINE_ZOOM, zoom));
export const sliderZoom = (value: number) => MIN_TIMELINE_ZOOM * (MAX_TIMELINE_ZOOM / MIN_TIMELINE_ZOOM) ** value;
export const zoomSlider = (zoom: number) =>
  Math.log(zoom / MIN_TIMELINE_ZOOM) / Math.log(MAX_TIMELINE_ZOOM / MIN_TIMELINE_ZOOM);

/** Shared geometry for clips, ruler, playhead, seeking, and pointer drafts. */
export class TimelineScale {
  readonly pixelsPerSecond: number;
  constructor(pixelsPerSecond: number) {
    this.pixelsPerSecond = pixelsPerSecond;
  }
  x(milliseconds: number) {
    return (milliseconds * this.pixelsPerSecond) / 1000;
  }
  time(pixels: number) {
    return Math.round((pixels * 1000) / this.pixelsPerSecond);
  }
  get tickMs() {
    return Math.max(1, Math.ceil(80 / this.pixelsPerSecond)) * 1000;
  }
}
