import { useNavigate } from "react-router";
import { useBackend } from "@/api/backend-context";
import { useRoomCatalog } from "@/features/room/use-room-catalog";
import { AssetSaveForm } from "@/features/assets/asset-save-form";
import { metadataForFilename } from "@/api/template";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";
import { Plus, Settings } from "lucide-react";
import type { ShowRoom } from "@/api/sequencer";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { RoomTemplateControls } from "@/features/room/editor/room-template-controls";
import { AngleField } from "@/features/room/editor/angle-field";
import { useShowProject, useShowStatus } from "../sequencer-context";

function RoomSettings({ room, close }: { room: ShowRoom; close: () => void }) {
  const status = useShowStatus();
  const backend = useBackend();
  const [draft, setDraft] = useState(room);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        aria-describedby="room-settings-help"
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[90vh] w-[min(92vw,560px)] overflow-auto"
      >
        <DialogTitle className="text-sm font-semibold">Room settings</DialogTitle>
        <p id="room-settings-help" className="my-3 text-xs text-muted-foreground">
          Fixtures keep their placement when templates change.
        </p>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await backend.assets.putRoom(draft);
              close();
            } catch (error) {
              setError(error instanceof Error ? error.message : "Could not save room");
            }
          }}
        >
          <label className="block space-y-1 text-xs">
            Room name
            <Input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          {draft.fixtures.map((fixture) =>
            fixture.kind !== "leds_band" ? (
              <p key={fixture.id} className="text-xs text-muted-foreground">
                {fixture.name}
              </p>
            ) : (
              <fieldset key={fixture.id} className="space-y-3 rounded-lg border border-border p-3">
                <legend className="px-1 text-xs">
                  {fixture.name} · {fixture.numberPoints} LEDs
                </legend>
                <AngleField
                  value={fixture.angle}
                  onChange={(angle) =>
                    setDraft({
                      ...draft,
                      fixtures: draft.fixtures.map((item) =>
                        item.kind === "leds_band" && item.id === fixture.id ? { ...item, angle } : item,
                      ),
                    })
                  }
                />
                <div className="grid grid-cols-3 gap-2">
                  {["X", "Y", "Z"].map((axis, index) => (
                    <label key={axis} className="space-y-1 text-xs">
                      {axis} (m)
                      <Input
                        type="number"
                        required
                        step=".01"
                        defaultValue={fixture.position[index]}
                        onBlur={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          if (!Number.isFinite(value)) return;
                          const position: [number, number, number] = [...fixture.position];
                          position[index] = value;
                          setDraft({
                            ...draft,
                            fixtures: draft.fixtures.map((item) =>
                              item.id === fixture.id ? { ...item, position } : item,
                            ),
                          });
                        }}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            ),
          )}
          {!draft.fixtures.length && <p className="text-xs text-muted-foreground">Add fixtures in /room.</p>}
          {error && (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" loading={status.busy}>
              Save room
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RoomTabs() {
  const project = useShowProject(),
    status = useShowStatus();
  const backend = useBackend();
  const catalog = useRoomCatalog();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false),
    [settings, setSettings] = useState(false);
  const selected = project?.rooms[0];
  return (
    <footer className="flex min-h-11 items-center gap-2 overflow-x-auto border-t border-border bg-card px-2">
      <label id="player-room-label" className="text-xs">
        Room
      </label>
      <Select value={project?.roomId ?? ""} onValueChange={(id) => navigate(`/player#${encodeURIComponent(id)}`)}>
        <SelectTrigger aria-labelledby="player-room-label" className="w-48">
          <SelectValue placeholder="Choose a room" />
        </SelectTrigger>
        <SelectContent>
          {catalog.data?.map((room) => (
            <SelectItem key={room.id} value={room.id}>
              {room.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selected && <RoomTemplateControls key={selected.id} roomId={selected.id} />}
      <IconButton label="Add room" disabled={status.disabled} onClick={() => setAdding(true)}>
        <Plus />
      </IconButton>
      <IconButton label="Room settings" disabled={!selected || status.disabled} onClick={() => setSettings(true)}>
        <Settings />
      </IconButton>
      {settings && selected && <RoomSettings room={selected} close={() => setSettings(false)} />}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent aria-describedby="new-room-help">
          <DialogTitle className="text-sm font-semibold">Create room</DialogTitle>
          <p id="new-room-help" className="my-3 text-xs text-muted-foreground">
            Each room has its own player and node templates.
          </p>
          <AssetSaveForm
            kind="rooms"
            rooms={[]}
            metadata={metadataForFilename("New room")}
            disabled={status.disabled}
            onCancel={() => setAdding(false)}
            onSave={async (metadata) => {
              const id = crypto.randomUUID();
              await backend.assets.putRoom({
                id,
                name: metadata.name,
                author: metadata.author,
                genre: metadata.genre,
                environment: "indoor",
                auditorium: null,
                fixtures: [],
                fixtureGroups: [],
                scenery: [],
                previewLighting: false,
                hardwarePatch: null,
              });
              setAdding(false);
              navigate(`/player#${id}`);
            }}
          />
        </DialogContent>
      </Dialog>
    </footer>
  );
}
