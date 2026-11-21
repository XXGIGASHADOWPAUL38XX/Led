import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CreationDialog, CreationForm } from "@/features/catalog/creation-dialog";
import { roomElementOptions } from "../element-registry";
import { useRoomEditor } from "../room-context";

export function AddRoomElement() {
  const { room, saving, save } = useRoomEditor();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" disabled={!room || saving} onClick={() => setOpen(true)}>
        <Plus className="size-3.5" /> Add element
      </Button>
      {open && (
        <CreationDialog
          itemName="element"
          options={roomElementOptions}
          onClose={() => setOpen(false)}
          renderForm={({ Fields, ...option }, step) => (
            <CreationForm
              {...step}
              description={option.description}
              defaultName={option.title}
              disabled={!room || saving}
              submit={async (name, fields) => {
                await save((room) => option.add(room, name, fields));
              }}
            >
              {Fields && <Fields />}
            </CreationForm>
          )}
        />
      )}
    </>
  );
}
