import { useEffect, useRef, type RefObject, type ClipboardEvent, type KeyboardEvent, type PointerEvent } from "react";
import { useSequencer, useSequencerEditor, useShowProject, useShowStatus } from "../sequencer-context";
import { CLIP_MIME, readClipClipboard, type ClipClipboard } from "../models/clip-clipboard";
import { placeClip } from "../models/clip-placement";
import { trackOffsets } from "../models/schedule";
import type { TimelineScale } from "../models/timeline-scale";

const editing = (target: EventTarget) =>
  (target as HTMLElement).closest('input,textarea,[contenteditable="true"],[role="dialog"]');

export function useTimelineShortcuts(
  viewport: RefObject<HTMLDivElement | null>,
  scale: TimelineScale,
  report: (error: string) => void,
) {
  const project = useShowProject(),
    store = useSequencer(),
    editor = useSequencerEditor(),
    status = useShowStatus();
  const clipboard = useRef("");
  const target = useRef<{ occurrenceId: string; time: number } | null>(null);
  const deleted = useRef<string | null>(null);
  useEffect(() => {
    const element = viewport.current;
    if (!element || status.disabled || !editor.clipId || document.querySelector('[role="dialog"]')) return;
    if (document.activeElement !== document.body && !element.contains(document.activeElement)) return;
    if (!project?.clips.some((clip) => clip.id === editor.clipId)) {
      editor.selectClip(null);
      return;
    }
    const clip = [...element.querySelectorAll<HTMLElement>("[data-template-clip]")].find(
      (element) => element.dataset.templateClip === editor.clipId,
    );
    clip?.querySelector<HTMLButtonElement>("[data-clip-body]")?.focus({ preventScroll: true });
  }, [viewport, project, editor, status.disabled]);
  return {
    onPointerMoveCapture(event: PointerEvent<HTMLElement>) {
      const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-music-row]");
      const lane = row?.querySelector<HTMLElement>("[data-template-lane]");
      if (!row || !lane || !project) return;
      const track = trackOffsets(project.tracks).find(({ track }) => track.id === row.dataset.musicRow);
      if (track)
        target.current = {
          occurrenceId: track.track.id,
          time: Math.max(0, scale.time(event.clientX - lane.getBoundingClientRect().left) - track.offset),
        };
    },
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      if ((event.target as HTMLElement).closest("[data-template-clip],button,input")) return;
      editor.selectClip(null);
      viewport.current?.focus({ preventScroll: true });
    },
    onCopy(event: ClipboardEvent<HTMLElement>) {
      if (!project || editing(event.target)) return;
      const clip = project.clips.find((clip) => clip.id === editor.clipId);
      if (!clip) return;
      const value: ClipClipboard = { version: 1, roomId: clip.roomId, clip };
      clipboard.current = JSON.stringify(value);
      event.clipboardData.setData(CLIP_MIME, clipboard.current);
      event.clipboardData.setData("text/plain", clipboard.current);
      event.preventDefault();
    },
    async onPaste(event: ClipboardEvent<HTMLElement>) {
      if (editing(event.target) || status.disabled) return;
      const current = store.snapshot!.project;
      const clip = readClipClipboard(
        event.clipboardData.getData(CLIP_MIME) || event.clipboardData.getData("text/plain") || clipboard.current,
        current,
      );
      if (!clip) return;
      event.preventDefault();
      const selected = current.clips.find((clip) => clip.id === editor.clipId);
      const destination =
        target.current ??
        (selected
          ? { occurrenceId: selected.occurrenceId, time: selected.endMs }
          : { occurrenceId: current.tracks[0]?.id, time: 0 });
      const next = placeClip(current, { ...clip, id: crypto.randomUUID() }, destination.occurrenceId, destination.time);
      if (!next) {
        report("No free interval can fit the copied clip in this music.");
        return;
      }
      if (await store.save({ ...current, clips: [...current.clips, next] })) {
        editor.selectClip(next.id);
        report("");
      }
    },
    async onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (editing(event.target) || status.disabled) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (await store.undo()) {
          const id = deleted.current;
          if (id && store.snapshot!.project.clips.some((clip) => clip.id === id)) editor.selectClip(id);
        }
      }
      if ((event.key === "Delete" || event.key === "Backspace") && editor.clipId) {
        event.preventDefault();
        deleted.current = editor.clipId;
        const current = store.snapshot!.project;
        if (await store.save({ ...current, clips: current.clips.filter((clip) => clip.id !== editor.clipId) })) {
          editor.selectClip(null);
          viewport.current?.focus({ preventScroll: true });
        }
      }
    },
  };
}
