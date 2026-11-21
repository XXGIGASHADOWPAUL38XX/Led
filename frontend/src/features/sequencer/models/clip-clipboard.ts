import type { ShowProject, TemplateClip } from "@/api/sequencer";
import { matchesFixture } from "./clip-assignment";

export const CLIP_MIME = "application/x-led-timeline-clip";
export type ClipClipboard = { version: 1; roomId: string; clip: TemplateClip };
export function readClipClipboard(text: string, project: ShowProject): TemplateClip | null {
  if (!text || text.length > 16_384) return null;
  try {
    const value = JSON.parse(text) as ClipClipboard;
    const clip = value?.clip;
    if (
      value.version !== 1 ||
      value.roomId !== project.roomId ||
      !clip ||
      clip.roomId !== project.roomId ||
      !project.templates.some((template) => template.id === clip.templateId)
    )
      return null;
    if (
      ![clip.startMs, clip.endMs].every(Number.isFinite) ||
      clip.startMs < 0 ||
      clip.endMs <= clip.startMs ||
      !clip.bindings ||
      typeof clip.bindings !== "object"
    )
      return null;
    const room = project.rooms.find((room) => room.id === clip.roomId)!;
    const asset = project.templates.find((asset) => asset.id === clip.templateId)!;
    if (
      Object.keys(clip.bindings).length !== Object.keys(asset.outputs).length ||
      !Object.entries(asset.outputs).every(([output, spec]) =>
        room.fixtures.some((fixture) => fixture.id === clip.bindings[output] && matchesFixture(fixture, output, spec)),
      )
    )
      return null;
    return {
      id: clip.id,
      templateId: clip.templateId,
      roomId: clip.roomId,
      occurrenceId: clip.occurrenceId,
      startMs: clip.startMs,
      endMs: clip.endMs,
      bindings: { ...clip.bindings },
    };
  } catch {
    return null;
  }
}
