import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import type { ShowProject, TemplateClip } from "@/api/sequencer";
import { placeClip, resizeClip } from "../models/clip-placement";
import { trackOffsets } from "../models/schedule";
import { TimelineScale } from "../models/timeline-scale";

export type ClipGesture = "move" | "start" | "end";
type Draft = {
  clip: TemplateClip;
  lane: HTMLElement;
  offset: number;
  duplicate: boolean;
  valid: boolean;
  mode: ClipGesture;
};
type Gesture = {
  x: number;
  y: number;
  latestX: number;
  latestY: number;
  scroll: number;
  viewport: HTMLElement;
  mode: ClipGesture;
  duplicate: boolean;
  copyId: string;
  moved: boolean;
  capture: HTMLElement;
  pointerId: number;
  project: ShowProject;
};

export function useClipInteraction(
  project: ShowProject,
  clip: TemplateClip,
  scale: TimelineScale,
  commit: (clip: TemplateClip) => void,
  report: (error: string) => void,
) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const gesture = useRef<Gesture | null>(null),
    animation = useRef(0);
  const tracks = trackOffsets(project.tracks);
  const source = tracks.find(({ track }) => track.id === clip.occurrenceId)!;
  const snap = Math.min(1000, scale.time(8));
  const clear = () => {
    const drag = gesture.current;
    gesture.current = null;
    cancelAnimationFrame(animation.current);
    if (drag?.capture.hasPointerCapture(drag.pointerId)) drag.capture.releasePointerCapture(drag.pointerId);
    setDraft(null);
  };
  useEffect(() => {
    return () => {
      const drag = gesture.current;
      gesture.current = null;
      cancelAnimationFrame(animation.current);
      if (drag?.capture.hasPointerCapture(drag.pointerId)) drag.capture.releasePointerCapture(drag.pointerId);
    };
  }, []);
  const valueAt = (drag: Gesture): Draft | null => {
    const row = document
      .elementsFromPoint(drag.latestX, drag.latestY)
      .map((element) => element.closest<HTMLElement>("[data-music-row]"))
      .find((row) => row && drag.viewport.contains(row));
    const target = drag.mode === "move" && row ? tracks.find(({ track }) => track.id === row.dataset.musicRow) : source;
    const lane =
      drag.mode === "move"
        ? row?.querySelector<HTMLElement>("[data-template-lane]")
        : drag.capture.closest<HTMLElement>("[data-template-lane]");
    if (!target || !lane || (drag.mode === "move" && !row)) return null;
    const delta = scale.time(drag.latestX - drag.x + drag.viewport.scrollLeft - drag.scroll);
    const base = { ...clip, id: drag.duplicate ? drag.copyId : clip.id };
    const value =
      drag.mode === "move"
        ? placeClip(project, base, target.track.id, clip.startMs + delta + source.offset - target.offset, snap)
        : resizeClip(project, clip, (drag.mode === "start" ? clip.startMs : clip.endMs) + delta, drag.mode, snap);
    return {
      clip: value ?? { ...base, occurrenceId: target.track.id, startMs: 0, endMs: clip.endMs - clip.startMs },
      lane,
      offset: target.offset,
      duplicate: drag.duplicate,
      valid: value !== null,
      mode: drag.mode,
    };
  };
  const preview = (drag: Gesture) => {
    const next = valueAt(drag);
    setDraft((previous) =>
      previous?.clip.startMs === next?.clip.startMs &&
      previous?.clip.endMs === next?.clip.endMs &&
      previous?.clip.occurrenceId === next?.clip.occurrenceId &&
      previous?.valid === next?.valid &&
      previous?.duplicate === next?.duplicate
        ? previous
        : next,
    );
  };
  const scrollFrame = () => {
    const drag = gesture.current;
    if (!drag) return;
    if (drag.moved) {
      const bounds = drag.viewport.getBoundingClientRect();
      const sidebar = Number.parseFloat(getComputedStyle(drag.viewport).getPropertyValue("--sequencer-sidebar-width"));
      const left = bounds.left + sidebar;
      const speed = (value: number, lower: number, upper: number) =>
        value < lower + 28
          ? -Math.min(16, (lower + 28 - value) / 3)
          : value > upper - 28
            ? Math.min(16, (value - upper + 28) / 3)
            : 0;
      const dx = drag.latestX >= left ? speed(drag.latestX, left, bounds.right) : 0;
      const dy = speed(drag.latestY, bounds.top + 36, bounds.bottom);
      if (dx || dy) {
        drag.viewport.scrollLeft += dx;
        drag.viewport.scrollTop += dy;
        preview(drag);
      }
    }
    animation.current = requestAnimationFrame(scrollFrame);
  };
  const accept = (value: TemplateClip) => {
    if (
      value.id !== clip.id ||
      value.occurrenceId !== clip.occurrenceId ||
      value.startMs !== clip.startMs ||
      value.endMs !== clip.endMs
    ) {
      report("");
      commit(value);
    }
  };
  return {
    draft,
    handlers: (mode: ClipGesture) => ({
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        const viewport = event.currentTarget.closest<HTMLElement>("[data-timeline-scroll]")!;
        const duplicate = mode === "move" && (event.metaKey || event.ctrlKey);
        gesture.current = {
          x: event.clientX,
          y: event.clientY,
          latestX: event.clientX,
          latestY: event.clientY,
          scroll: viewport.scrollLeft,
          viewport,
          mode,
          duplicate,
          copyId: crypto.randomUUID(),
          moved: false,
          capture: event.currentTarget,
          pointerId: event.pointerId,
          project,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        animation.current = requestAnimationFrame(scrollFrame);
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const drag = gesture.current;
        if (!drag) return;
        drag.latestX = event.clientX;
        drag.latestY = event.clientY;
        drag.duplicate = drag.mode === "move" && (event.metaKey || event.ctrlKey);
        drag.moved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3;
        if (drag.moved) preview(drag);
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const drag = gesture.current;
        if (!drag) return;
        drag.latestX = event.clientX;
        drag.latestY = event.clientY;
        drag.duplicate = drag.mode === "move" && (event.metaKey || event.ctrlKey);
        const next = valueAt(drag);
        clear();
        if (!drag.moved) return;
        if (project !== drag.project) {
          report("The timeline changed. Try the move again.");
          return;
        }
        if (!next?.valid) {
          report("No free interval can fit this clip in the destination music.");
          return;
        }
        accept(next.clip);
      },
      onPointerCancel: clear,
      onLostPointerCapture: clear,
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (event.key === "Escape") {
          clear();
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
        if (vertical && mode !== "move") return;
        const target = vertical ? tracks[tracks.indexOf(source) + (event.key === "ArrowUp" ? -1 : 1)] : source;
        if (!target) return;
        const delta = vertical ? 0 : (event.shiftKey ? 100 : 1000) * (event.key === "ArrowLeft" ? -1 : 1);
        const value =
          mode === "move"
            ? placeClip(project, clip, target.track.id, clip.startMs + delta, 0)
            : resizeClip(project, clip, (mode === "start" ? clip.startMs : clip.endMs) + delta, mode, 0);
        if (value) accept(value);
        else report("No free interval can fit this clip in that music.");
      },
    }),
  };
}
