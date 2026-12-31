import { useContext, useEffect, useEffectEvent, useRef } from "react";
import { useBackend } from "@/api/backend-context";
import type { ArrayValue } from "@/api/protocol";
import type { ViewSettings } from "@/api/template";
import type { ViewDefinition } from "../nodes/definition";
import { drawStream, samples } from "./canvas-renderer";
import { drawClustering } from "./clustering-renderer";
import { drawClusterScatter, drawScatter } from "./scatter-renderer";
import { drawSegments } from "./segment-renderer";
import { drawAngle } from "./angle-renderer";
import { ScatterTrail } from "./scatter-trail";
import { MapStreamScope, mapStreamPort } from "./map-stream-scope";
import type { PlaybackTiming, TrackClock } from "./offline-port-data";
import { useOfflinePlaybackIndex } from "./use-offline-playback-index";

/** Frame notifications only schedule a draw; React handles configuration changes. */
export function StreamCanvas({
  nodeId,
  view,
  settings,
  title,
  clusteringAxes = 0,
  dimensions,
  seriesCount,
  seriesOffset,
  offlinePoints,
  playbackClock,
  playbackTiming,
}: {
  nodeId: string;
  view: ViewDefinition;
  settings: ViewSettings;
  title: string;
  clusteringAxes?: number;
  dimensions?: number;
  seriesCount: number;
  seriesOffset: number;
  offlinePoints?: ArrayValue;
  playbackClock?: TrackClock;
  playbackTiming?: PlaybackTiming;
}) {
  const backend = useBackend();
  const scope = useContext(MapStreamScope);
  const streamNode = scope?.mapper ?? nodeId;
  const port = (name: string | undefined) => name && mapStreamPort(scope, nodeId, name);
  const canvas = useRef<HTMLCanvasElement>(null);
  const history = useRef<number[][]>([]);
  const previous = useRef<unknown>(null);
  const camera = useRef([-0.7, 0.45]);
  const trail = useRef(new ScatterTrail());
  const redraw = useRef<(() => void) | null>(null);
  const data = port(view.data);
  const colors = port(view.colors);
  const status = port(view.status);
  const isOffline = offlinePoints !== undefined;
  const playbackIndex = useOfflinePlaybackIndex(playbackClock, playbackTiming);
  const activePoint = playbackIndex === null ? null : Math.floor(playbackIndex);
  const drawFrame = useEffectEvent((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    if (offlinePoints) {
      drawClusterScatter(ctx, width, height, offlinePoints, camera.current, activePoint);
      return;
    }
    const value = backend.array(streamNode, data!);
    if (view.kind === "clustering") drawClustering(ctx, width, height, value, clusteringAxes);
    else if (view.kind === "segment-groups" || view.kind === "note-circle")
      drawSegments(
        ctx,
        width,
        height,
        value,
        status ? backend.array(streamNode, status) : null,
        view.kind === "note-circle",
      );
    else if (view.kind === "angle") drawAngle(ctx, width, height, value);
    else if (view.kind === "scatter")
      drawScatter(
        ctx,
        width,
        height,
        value,
        backend.array(streamNode, status!),
        trail.current.points,
        settings,
        camera.current,
      );
    else
      drawStream(
        ctx,
        width,
        height,
        value,
        colors ? backend.array(streamNode, colors) : null,
        view,
        settings,
        history.current,
        seriesOffset,
      );
  });
  const updateFrame = useEffectEvent(() => {
    if (isOffline) return;
    const value = backend.array(streamNode, data!);
    if (view.kind === "scatter") {
      const ready = backend.array(streamNode, status!);
      trail.current.update(value, Number(ready?.data[1]) === 1, settings.historyLength ?? 100);
    }
    if (view.kind === "meter" && value !== null && value !== previous.current) {
      const data = samples(value);
      for (let row = 0; row < seriesCount; row++) {
        (history.current[row] ??= []).push(Number(data[seriesOffset + row] ?? NaN));
      }
      previous.current = value;
    }
    if (view.kind === "meter")
      for (const values of history.current)
        values.splice(0, Math.max(0, values.length - (settings.historyLength ?? 100)));
  });
  useEffect(() => {
    const element = canvas.current!;
    const ctx = element.getContext("2d");
    if (!ctx) return;
    let frame = 0,
      visible = false;
    const draw = () => {
      frame = 0;
      const width = element.clientWidth,
        height = element.clientHeight;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      const pixelsWide = Math.round(width * ratio),
        pixelsHigh = Math.round(height * ratio);
      if (element.width !== pixelsWide) element.width = pixelsWide;
      if (element.height !== pixelsHigh) element.height = pixelsHigh;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawFrame(ctx, width, height);
    };
    const schedule = () => {
      if (visible && !frame) frame = requestAnimationFrame(draw);
    };
    const update = () => {
      if (!visible) return;
      updateFrame();
      schedule();
    };
    let subscriptions: (() => void)[] = [];
    const unsubscribe = () => {
      for (const off of subscriptions) off();
      subscriptions = [];
    };
    let drag: { x: number; y: number; id: number } | null = null;
    const down = (event: PointerEvent) => {
      if (dimensions !== 3 || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      element.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
    };
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      event.stopPropagation();
      camera.current[0] += (event.clientX - drag.x) * 0.01;
      camera.current[1] = Math.max(-1.5, Math.min(1.5, camera.current[1] + (event.clientY - drag.y) * 0.01));
      drag.x = event.clientX;
      drag.y = event.clientY;
      schedule();
    };
    const up = () => {
      drag = null;
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    element.addEventListener("lostpointercapture", up);
    const resize = new ResizeObserver(schedule);
    resize.observe(element);
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === visible) return;
      visible = entry.isIntersecting;
      if (visible) {
        if (!isOffline) {
          subscriptions = [backend.watchArray(streamNode, data!, update)];
          if (colors && colors !== data) subscriptions.push(backend.watchArray(streamNode, colors, schedule));
          if (status && status !== data) subscriptions.push(backend.watchArray(streamNode, status, update));
        }
        update();
      } else {
        unsubscribe();
        cancelAnimationFrame(frame);
        frame = 0;
      }
    });
    visibility.observe(element);
    redraw.current = update;
    return () => {
      redraw.current = null;
      unsubscribe();
      resize.disconnect();
      visibility.disconnect();
      cancelAnimationFrame(frame);
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      element.removeEventListener("lostpointercapture", up);
      if (drag && element.hasPointerCapture(drag.id)) element.releasePointerCapture(drag.id);
    };
  }, [backend, streamNode, data, colors, status, dimensions, isOffline]);
  useEffect(() => {
    redraw.current?.();
  }, [view, settings, clusteringAxes, offlinePoints, activePoint]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={title}
      className={`block w-full ${dimensions === 3 ? "cursor-grab touch-none active:cursor-grabbing" : ""} ${["clustering", "cluster-scatter", "scatter", "angle", "segment-groups", "note-circle"].includes(view.kind) ? "aspect-square" : view.kind === "color" ? "h-14" : view.kind === "trigger" ? "h-10" : "h-36"}`}
    />
  );
}
