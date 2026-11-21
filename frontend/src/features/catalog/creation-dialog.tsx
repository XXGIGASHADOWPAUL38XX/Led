import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { TextElement } from "../nodes/elements/text-element";

export type CreationOption = { type: string; title: string; category: string };
export type CreationStep = { itemName: string; onBack: () => void; onClose: () => void };

export function CreationDialog<T extends CreationOption>({
  itemName,
  options,
  onClose,
  renderForm,
}: {
  itemName: string;
  options: readonly T[];
  onClose: () => void;
  renderForm: (choice: T, step: CreationStep) => ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [type, setType] = useState("");
  const choice = options.find((option) => option.type === type);
  const choices = options
    .filter((item) => `${item.type} ${item.title} ${item.category}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  const folders = new Map<string, { item: T; index: number }[]>();
  choices.forEach((item, index) => {
    if (!folders.has(item.category)) folders.set(item.category, []);
    folders.get(item.category)!.push({ item, index });
  });
  useEffect(() => {
    dialog.current?.querySelector("[data-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [selected, type, query]);
  useEffect(() => {
    if (!type) search.current?.focus();
  }, [type]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        ref={dialog}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          search.current?.focus();
        }}
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[85vh] w-[min(90vw,420px)] overflow-y-auto"
      >
        <div className="mb-4 flex items-center justify-between">
          <DialogTitle className="text-sm font-semibold">{choice?.title ?? `Add ${itemName}`}</DialogTitle>
          <DialogClose asChild>
            <IconButton variant="ghost" label={`Close add ${itemName}`} className="-m-1.5 text-muted-foreground">
              <X className="size-4" />
            </IconButton>
          </DialogClose>
        </div>
        {choice ? (
          renderForm(choice, { itemName, onBack: () => setType(""), onClose })
        ) : (
          <>
            <Input
              ref={search}
              aria-label={`Search ${itemName}s`}
              placeholder={`Search ${itemName}s…`}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelected(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setSelected((index) =>
                    Math.max(0, Math.min(choices.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))),
                  );
                }
                if (event.key === "Enter" && choices[selected]) {
                  event.preventDefault();
                  setType(choices[selected].type);
                }
              }}
              className="mb-3 p-3 text-sm"
            />
            <div className="max-h-80 space-y-1 overflow-y-auto">
              {[...folders].map(([folder, items]) => (
                <details
                  key={folder}
                  open={Boolean(query) || items.some((item) => item.index === selected)}
                  className="rounded-lg border border-white/5 bg-black/10"
                >
                  <summary className="cursor-pointer px-3 py-2 text-xs text-zinc-300">
                    <span className="ml-1 capitalize">{folder}</span>
                    <span className="ml-2 text-2xs text-muted-foreground">{items.length}</span>
                  </summary>
                  <div className="space-y-0.5 px-2 pb-2">
                    {items.map(({ item, index }) => (
                      <button
                        key={item.type}
                        type="button"
                        data-selected={selected === index}
                        onClick={() => setType(item.type)}
                        className={`block w-full rounded-md px-3 py-2 text-left text-xs ${selected === index ? "bg-violet-400/15 text-violet-200" : "text-zinc-400 hover:bg-white/5"}`}
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                </details>
              ))}
              {!choices.length && <p className="p-3 text-xs text-muted-foreground">No matching {itemName}s.</p>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CreationForm({
  itemName,
  onBack,
  onClose,
  description,
  defaultName,
  disabled,
  submit,
  children,
}: CreationStep & {
  description: string;
  defaultName: string;
  disabled?: boolean;
  submit: (name: string, fields: FormData) => Promise<void>;
  children: ReactNode;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled || busy) return;
        setBusy(true);
        setError("");
        try {
          await submit(name.trim() || defaultName, new FormData(event.currentTarget));
          onClose();
        } catch (error) {
          setError(error instanceof Error ? error.message : `Could not create ${itemName}.`);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-xs text-zinc-400">{description}</p>
      <TextElement label="Name" value={name} onValueChange={setName} placeholder={defaultName} />
      {children}
      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
      <div className="flex justify-between gap-2 pt-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={onBack} className="text-zinc-400">
          Back
        </Button>
        <Button type="submit" loading={busy} disabled={disabled} className="px-4">
          {busy ? "Creating…" : `Create ${itemName}`}
        </Button>
      </div>
    </form>
  );
}
