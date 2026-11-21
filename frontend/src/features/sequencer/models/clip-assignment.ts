import type { ShowProject, ShowRoom, ShowTemplate, TemplateClip } from "@/api/sequencer";
import { clipError } from "./schedule";

type Fixture = ShowRoom["fixtures"][number];
type Output = ShowTemplate["outputs"][string];

export function matchesFixture(fixture: Fixture, outputId: string, spec: Output) {
  if (spec.kind === "leds_band") return fixture.kind === "leds_band" && fixture.numberPoints === spec.numberPoints;
  if (fixture.kind !== spec.kind || fixture.id !== outputId) return false;
  return (
    spec.kind !== "led_video_panel" ||
    (fixture.kind === "led_video_panel" && fixture.rows === spec.rows && fixture.columns === spec.columns)
  );
}

export function outputLabel(spec: Output) {
  return spec.kind === "leds_band" ? `${spec.numberPoints}-LED band` : spec.kind.replaceAll("_", " ");
}

export function defaultClipBindings(room: ShowRoom, asset: ShowTemplate | undefined): Record<string, string> {
  const bindings: Record<string, string> = {};
  for (const [output, spec] of Object.entries(asset?.outputs ?? {})) {
    if (room.fixtures.some((fixture) => fixture.id === output && matchesFixture(fixture, output, spec))) {
      bindings[output] = output;
    }
  }
  for (const [output, spec] of Object.entries(asset?.outputs ?? {})) {
    if (bindings[output]) continue;
    const available = room.fixtures.filter(
      (fixture) => matchesFixture(fixture, output, spec) && !Object.values(bindings).includes(fixture.id),
    );
    const fixture = available.find((fixture) => fixture.name === output) ?? available[0];
    if (fixture) bindings[output] = fixture.id;
  }
  return bindings;
}

/** Shared atomic assignment for direct drops and the editable clip form. */
export function assignTemplateClip(
  project: ShowProject,
  asset: ShowTemplate,
  draft: Omit<TemplateClip, "bindings">,
  choices: Record<string, string | null>,
) {
  const room = project.rooms.find((room) => room.id === draft.roomId);
  if (!room || asset.roomId !== room.id) throw Error("The template must belong to this room.");
  const problem = clipError(project, { ...draft, bindings: {} });
  if (problem) throw Error(problem);
  const bindings: Record<string, string> = {};
  for (const [output, spec] of Object.entries(asset.outputs)) {
    const id = choices[output];
    if (!id) throw Error(`Choose a matching ${outputLabel(spec)} for ${output} in /room.`);
    if (!room.fixtures.some((fixture) => fixture.id === id && matchesFixture(fixture, output, spec)))
      throw Error("The room fixture must match the template output.");
    bindings[output] = id;
  }
  if (new Set(Object.values(bindings)).size !== Object.keys(bindings).length)
    throw Error("Use a distinct fixture for each output.");
  const clip: TemplateClip = { ...draft, bindings };
  return {
    clip,
    project: {
      ...project,
      templates: project.templates.some((item) => item.id === asset.id)
        ? project.templates
        : [...project.templates, asset],
      clips: [...project.clips.filter((item) => item.id !== clip.id), clip],
    },
  };
}
