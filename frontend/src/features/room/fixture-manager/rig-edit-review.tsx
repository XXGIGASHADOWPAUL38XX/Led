import { Button } from "@/components/ui/button";
import type { ShowRoom } from "@/api/sequencer";

export function RigEditReview({
  current,
  draft,
  busy,
  cancel,
  apply,
}: {
  current: ShowRoom;
  draft: ShowRoom;
  busy: boolean;
  cancel: () => void;
  apply: () => void;
}) {
  const byId = new Map(current.fixtures.map((item) => [item.id, item]));
  const oldGroups = new Map(current.fixtureGroups.map((group) => [group.id, group]));
  const previousPatch = new Map(current.hardwarePatch?.entries?.map((item) => [item.fixtureId, item]));
  const nextPatch = new Map(draft.hardwarePatch?.entries?.map((item) => [item.fixtureId, item]));
  const nextIds = new Set(draft.fixtures.map((item) => item.id));
  const nextGroups = new Set(draft.fixtureGroups.map((item) => item.id));
  const describePatch = (entry?: { universe?: number; address: number }) =>
    entry ? `Universe ${entry.universe ?? 1}, address ${entry.address}` : "Unpatched";
  const changes = current.fixtures.filter((item) => !nextIds.has(item.id)).map(({ name }) => `Delete ${name}`);
  for (const fixture of draft.fixtures) {
    const before = byId.get(fixture.id);
    const old = describePatch(previousPatch.get(fixture.id)),
      next = describePatch(nextPatch.get(fixture.id));
    if (!before) changes.push(`Add ${fixture.name}${nextPatch.has(fixture.id) ? ` · ${next}` : ""}`);
    else {
      if (before.name !== fixture.name) changes.push(`Rename ${before.name} → ${fixture.name}`);
      if (old !== next) changes.push(`${fixture.name} · ${old} → ${next}`);
      if (
        fixture.kind === "gdtf" &&
        (before.kind !== "gdtf" ||
          before.profileRevision !== fixture.profileRevision ||
          before.mode.name !== fixture.mode.name)
      ) {
        changes.push(`${fixture.name} · Use ${fixture.manufacturer} ${fixture.model}, ${fixture.mode.name}`);
      }
    }
  }
  changes.push(
    ...current.fixtureGroups.filter((group) => !nextGroups.has(group.id)).map(({ name }) => `Remove group ${name}`),
  );
  changes.push(
    ...draft.fixtureGroups
      .filter((group) => group.fixtureIds.length !== oldGroups.get(group.id)?.fixtureIds.length)
      .map(({ name, fixtureIds }) => `${name} · ${fixtureIds.length} remaining fixtures`),
  );
  return (
    <section aria-label="Review rig changes" className="space-y-3 rounded-md border bg-background p-3">
      <h3 className="text-sm font-medium">Review changes</h3>
      {changes.length ? (
        <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-4 text-xs">
          {changes.map((change, index) => (
            <li key={index}>{change}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No changes.</p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={cancel}>
          Cancel
        </Button>
        <Button size="sm" loading={busy} disabled={!changes.length} onClick={apply}>
          Apply changes
        </Button>
      </div>
    </section>
  );
}
