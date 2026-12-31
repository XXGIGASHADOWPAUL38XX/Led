import { useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input, fieldClassName } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ShowFixture, ShowRoom } from "@/api/sequencer";
import { roomElementOptions } from "../element-registry";
import { useRoomEditor } from "../room-context";

type Group = ShowRoom["fixtureGroups"][number];
const maxMembers = 64;
const kindLabel = (kind: ShowFixture["kind"]) =>
  roomElementOptions.find((option) => option.type === kind)?.title ?? kind;

function compatible(a: ShowFixture, b: ShowFixture) {
  if (a.kind === "gdtf")
    return (
      b.kind === a.kind &&
      a.mode.controls.length === b.mode.controls.length &&
      a.mode.controls.every((control) =>
        b.mode.controls.some(
          (other) =>
            control.id === other.id && control.unit === other.unit && control.default.length === other.default.length,
        ),
      )
    );
  if (a.kind === "leds_band") return b.kind === a.kind && a.numberPoints === b.numberPoints;
  if (a.kind === "led_video_panel") return b.kind === a.kind && a.rows === b.rows && a.columns === b.columns;
  return a.kind === b.kind;
}

function GroupForm({ room, group, close }: { room: ShowRoom; group?: Group; close: () => void }) {
  const { save, saving } = useRoomEditor();
  const [name, setName] = useState(group?.name ?? "");
  const [filter, setFilter] = useState<ShowFixture["kind"] | "">("");
  const [members, setMembers] = useState<string[]>(group?.fixtureIds ?? []);
  const [error, setError] = useState("");
  const typeId = useId();
  const dragging = useRef<string | null>(null);
  const taken = new Set(room.fixtureGroups.filter((item) => item.id !== group?.id).flatMap((item) => item.fixtureIds));
  const fixtures = room.fixtures.filter((item) => !taken.has(item.id));
  const byId = new Map(fixtures.map((item) => [item.id, item]));
  const first = byId.get(members[0]);
  const kinds = [...new Set(fixtures.map((item) => item.kind))];
  const available = fixtures.filter(
    (item) => (!filter || filter === item.kind) && (!first || compatible(first, item)) && !members.includes(item.id),
  );
  const allMatch = available.length > 0 && available.every((item) => compatible(available[0], item));

  function move(id: string, target: number) {
    setMembers((current) => {
      const at = current.indexOf(id);
      if (at < 0 || target < 0 || target >= current.length || target === at) return current;
      const order = current.filter((item) => item !== id);
      order.splice(target, 0, id);
      return order;
    });
  }

  async function submit(next?: Omit<Group, "previewLighting">) {
    setError("");
    try {
      await save((current) => {
        const groups = current.fixtureGroups;
        if (group && !groups.some((item) => item.id === group.id)) throw Error("This group has already been removed.");
        return {
          ...current,
          fixtureGroups: group
            ? groups.flatMap((item) => (item.id !== group.id ? [item] : next ? [{ ...item, ...next }] : []))
            : next
              ? [...groups, { ...next, previewLighting: null }]
              : groups,
        };
      });
      close();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save the fixture group.");
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const [first, second, ...rest] = members;
        const label = name.trim();
        if (saving || !first || !second || !label) return;
        void submit({
          id: group?.id ?? `room-group:${crypto.randomUUID()}`,
          name: label,
          fixtureIds: [first, second, ...rest],
        });
      }}
    >
      <DialogTitle className="text-sm font-semibold">{group ? "Edit fixture group" : "New fixture group"}</DialogTitle>
      <label className="block space-y-1 text-xs">
        Name
        <Input autoFocus value={name} onChange={(event) => setName(event.currentTarget.value)} required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <section aria-label="Available fixtures" className="min-w-0 space-y-2">
          <div className="space-y-1 text-xs">
            <label htmlFor={typeId} className="block">
              Fixture type
            </label>
            <select
              id={typeId}
              className={`${fieldClassName} px-2 py-1.5 text-xs`}
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value as typeof filter)}
            >
              <option value="">All fixture types</option>
              {kinds.map((kind) => (
                <option key={kind} value={kind}>
                  {kindLabel(kind)}
                </option>
              ))}
            </select>
          </div>
          <ul className="max-h-52 space-y-1 overflow-y-auto rounded-md border border-border p-1">
            {available.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="hover:bg-accent w-full rounded px-2 py-1.5 text-left text-xs disabled:opacity-50"
                  disabled={members.length >= maxMembers || saving}
                  onClick={() => setMembers((current) => [...current, item.id])}
                >
                  {item.name}
                </button>
              </li>
            ))}
            {!available.length && <li className="p-2 text-xs text-muted-foreground">No matching fixtures.</li>}
          </ul>
          <Button
            variant="outline"
            size="sm"
            disabled={!allMatch || !available.length || members.length >= maxMembers || saving}
            onClick={() =>
              setMembers((current) => [...current, ...available.map((item) => item.id)].slice(0, maxMembers))
            }
          >
            Add all matching
          </Button>
        </section>
        <section aria-label="Column order" className="min-w-0 space-y-2">
          <h3 className="text-xs">Column order</h3>
          <ol className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border p-1">
            {members.map((id, index) => {
              const label = byId.get(id)?.name ?? id;
              return (
                <li
                  key={id}
                  className="flex items-center gap-1 rounded px-1 text-xs"
                  onDragOver={(event) => {
                    if (dragging.current) event.preventDefault();
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragging.current && !saving) move(dragging.current, index);
                    dragging.current = null;
                  }}
                >
                  <span
                    title="Drag to reorder"
                    className="cursor-grab text-muted-foreground"
                    draggable={!saving}
                    onDragStart={(event) => {
                      dragging.current = id;
                      event.dataTransfer.setData("text/plain", id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      dragging.current = null;
                    }}
                  >
                    <GripVertical className="size-3" />
                  </span>
                  <span className="w-5 text-right text-muted-foreground tabular-nums">{index + 1}.</span>
                  <span className="min-w-0 flex-1 truncate" title={label}>
                    {label}
                  </span>
                  <IconButton
                    label={`Move ${label} up`}
                    disabled={saving || index === 0}
                    onClick={() => move(id, index - 1)}
                  >
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    label={`Move ${label} down`}
                    disabled={saving || index === members.length - 1}
                    onClick={() => move(id, index + 1)}
                  >
                    <ArrowDown />
                  </IconButton>
                  <IconButton
                    label={`Remove ${label} from group`}
                    disabled={saving}
                    onClick={() => setMembers((current) => current.filter((item) => item !== id))}
                  >
                    <X />
                  </IconButton>
                </li>
              );
            })}
            {!members.length && <li className="p-2 text-xs text-muted-foreground">Select at least two fixtures.</li>}
          </ol>
        </section>
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <Button
            type="submit"
            loading={saving}
            disabled={members.length < 2 || !name.trim() || members.some((id) => !byId.has(id))}
          >
            Save group
          </Button>
          <Button variant="ghost" disabled={saving} onClick={close}>
            Cancel
          </Button>
        </div>
        {group && (
          <Button variant="destructive" disabled={saving} onClick={() => void submit()}>
            Delete group
          </Button>
        )}
      </div>
    </form>
  );
}

export function FixtureGroupsEditor() {
  const { room, save, saving } = useRoomEditor();
  const [editing, setEditing] = useState<"new" | { groupId: string } | null>(null);
  if (!room) return null;
  const group =
    editing && editing !== "new" ? room.fixtureGroups.find((item) => item.id === editing.groupId) : undefined;
  return (
    <section aria-label="Fixture groups" className="space-y-2 border-y border-border py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">Fixture groups</h3>
        <Button
          variant="outline"
          size="sm"
          disabled={saving || room.fixtures.length < 2}
          onClick={() => setEditing("new")}
        >
          <Plus /> New group
        </Button>
      </div>
      {room.fixtureGroups.map((item) => (
        <div key={item.id} className="rounded-md border border-border">
          <Button
            variant="ghost"
            className="w-full justify-between gap-2"
            aria-label={`Edit ${item.name}`}
            disabled={saving}
            onClick={() => setEditing({ groupId: item.id })}
          >
            <span className="truncate">{item.name}</span>
            <span className="shrink-0 text-muted-foreground">{item.fixtureIds.length} fixtures</span>
          </Button>
          <label className="flex items-center justify-between gap-2 px-2 pb-2 text-xs text-muted-foreground">
            Show lighting
            <Switch
              aria-label={`Show lighting for ${item.name}`}
              checked={item.previewLighting ?? room.previewLighting}
              disabled={saving}
              onCheckedChange={(previewLighting) => {
                void save((current) => ({
                  ...current,
                  fixtureGroups: current.fixtureGroups.map((group) =>
                    group.id === item.id ? { ...group, previewLighting } : group,
                  ),
                })).catch(() => {});
              }}
            />
          </label>
        </div>
      ))}
      {(editing === "new" || group) && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !saving) setEditing(null);
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            onInteractOutside={(event) => event.preventDefault()}
            className="max-h-[85vh] w-[min(92vw,650px)] overflow-y-auto"
          >
            <GroupForm key={group?.id ?? "new"} room={room} group={group} close={() => setEditing(null)} />
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
