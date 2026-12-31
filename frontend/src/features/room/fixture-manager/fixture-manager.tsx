import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FixturePicker } from "../hardware/fixture-picker";
import { useFixtureCatalog } from "../hardware/use-fixture-catalog";
import { useRoomEditor } from "../room-context";
import { FixtureInspector } from "./fixture-inspector";
import { FixtureTable } from "./fixture-table";
import { PatchSheetControls } from "./patch-sheet-controls";
import { RigEditReview } from "./rig-edit-review";
import { useRigEditor } from "./use-rig-editor";

function ManagerContent({ roomId, close }: { roomId: string; close: () => void }) {
  const { locateFixture } = useRoomEditor();
  const { rig, draft, setDraft, mutation, patchSheet } = useRigEditor(roomId);
  const [selected, setSelected] = useState<string[]>([]);
  const current = rig.data?.room;
  if (!current) {
    return (
      <p role={rig.error ? "alert" : "status"} className="text-sm">
        {rig.error?.message ?? "Loading fixtures…"}
      </p>
    );
  }
  const visible = draft?.room ?? current;
  const ids = selected.filter((id) => current.fixtures.some((fixture) => fixture.id === id));
  const pending = mutation.isPending;
  const locked = Boolean(draft) || pending;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <FixturePicker
          disabled={locked}
          onConfirm={async (profile, mode, quantity) => {
            await mutation.mutateAsync({
              kind: "preview",
              operations: [
                {
                  kind: "add",
                  fixtures: Array.from({ length: quantity }, (_, index) => ({
                    id: `room-fixture:${crypto.randomUUID()}`,
                    name: quantity === 1 ? profile.model : `${profile.model} ${index + 1}`,
                    kind: "gdtf",
                    manufacturer: profile.manufacturer,
                    model: profile.model,
                    mode,
                    profileRevision: profile.revision,
                    position: [(index - (quantity - 1) / 2) * 0.6, 3.5, -6],
                    rotation: [0, 0, 0],
                  })),
                },
              ],
            });
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={locked || !rig.data?.canUndo}
          onClick={() => mutation.mutate({ kind: "undo" })}
        >
          Undo rig edit
        </Button>
        <PatchSheetControls
          roomName={current.name}
          disabled={locked}
          read={patchSheet}
          load={async (csv) => {
            await mutation.mutateAsync({ kind: "import", csv });
          }}
        />
      </div>
      {mutation.error && (
        <p role="alert" className="border-destructive/40 text-destructive rounded border p-2 text-xs">
          {mutation.error.message}
        </p>
      )}
      {draft && (
        <RigEditReview
          current={current}
          draft={draft.room}
          busy={pending}
          cancel={() => {
            setDraft(undefined);
            mutation.reset();
          }}
          apply={() => mutation.mutate({ kind: "apply" })}
        />
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <FixtureTable room={visible} selected={ids} onSelectionChange={setSelected} />
        <FixtureInspector
          key={JSON.stringify([rig.data?.revision, ids])}
          room={current}
          ids={ids}
          busy={locked}
          onPreview={async (operations) => {
            await mutation.mutateAsync({ kind: "preview", operations });
          }}
          locate={(fixture) => {
            locateFixture(fixture);
            close();
          }}
        />
      </div>
    </div>
  );
}

export function FixtureManager() {
  const { room, saving } = useRoomEditor();
  useFixtureCatalog(Boolean(room));
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={!room || saving}>
          Manage fixtures
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[min(74rem,calc(100vw-2rem))] space-y-4 overflow-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <DialogTitle>Manage fixtures</DialogTitle>
            <DialogDescription>Set fixture names, profiles, and DMX addresses for {room?.name}.</DialogDescription>
          </div>
          <DialogClose asChild>
            <Button size="sm" variant="ghost">
              Close
            </Button>
          </DialogClose>
        </div>
        {open && room && <ManagerContent roomId={room.id} close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}
