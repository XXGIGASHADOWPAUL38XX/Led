import { useState } from "react";
import { useBackend } from "@/api/backend-context";
import { unwrap } from "@/api/client";
import type { components } from "@/api/schema";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FixtureCatalogBrowser } from "./fixture-catalog-browser";

type Profile = components["schemas"]["FixtureProfile"];

export function FixturePicker({
  disabled,
  replacement = false,
  onConfirm,
}: {
  disabled?: boolean;
  replacement?: boolean;
  onConfirm: (profile: Profile, mode: Profile["modes"][number], quantity: number) => Promise<void>;
}) {
  const { http } = useBackend();
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile>();
  const [modeName, setModeName] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mode = profile?.modes.find(({ name }) => name === modeName);

  async function run(operation: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  function select(profile: Profile) {
    setProfile(profile);
    setModeName(profile.modes[0]?.name ?? "");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (next) {
          setProfile(undefined);
          setError("");
          setQuantity(1);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          {replacement ? "Replace profile" : "Add fixtures"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] space-y-3 overflow-y-auto">
        <DialogTitle>{replacement ? "Replace fixture profile" : "Add fixtures"}</DialogTitle>
        <DialogDescription>Browse fixture models and choose their DMX mode.</DialogDescription>
        {open && (
          <FixtureCatalogBrowser
            busy={busy}
            selectedRevision={profile?.share_revision}
            onSelect={(revision) =>
              void run(async () =>
                select(
                  (await unwrap(
                    http.GET("/api/v1/fixtures/gdtf-share/{revision}", {
                      params: { path: { revision } },
                    }),
                  )) as Profile,
                ),
              )
            }
          />
        )}
        <details className="space-y-1 text-xs">
          <summary className="cursor-pointer text-muted-foreground">Import a .gdtf file</summary>
          <Input
            type="file"
            aria-label="GDTF fixture file"
            accept=".gdtf"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              void run(async () => {
                if (file.size > 16 * 1024 * 1024) throw Error("GDTF archive exceeds 16 MB.");
                const archive = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
                  reader.onerror = reject;
                  reader.readAsDataURL(file);
                });
                select((await unwrap(http.POST("/api/v1/fixtures/import", { body: { archive } }))) as Profile);
              });
            }}
          />
        </details>
        {profile && (
          <label className="block space-y-1 text-xs">
            <span>
              {profile.manufacturer} {profile.model} · DMX mode
            </span>
            <select
              className="w-full rounded-md border border-border bg-background p-2"
              value={modeName}
              onChange={(event) => setModeName(event.target.value)}
            >
              {profile.modes.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name} · {Math.max(...item.channels.flatMap((channel) => channel.offsets))} ch
                </option>
              ))}
            </select>
          </label>
        )}
        {mode && !replacement && (
          <label className="block space-y-1 text-xs">
            <span>Quantity</span>
            <Input
              type="number"
              min={1}
              max={64}
              value={quantity}
              onChange={(event) => setQuantity(event.target.valueAsNumber || 0)}
            />
          </label>
        )}
        {mode && (
          <p className="text-xs text-muted-foreground">
            {mode.controls.length} controls · {mode.warnings?.length ?? 0} import notices
          </p>
        )}
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {error}
          </p>
        )}
        <div className="flex justify-between gap-2">
          <a className="text-xs text-muted-foreground" href="https://gdtf-share.com/" target="_blank" rel="noreferrer">
            <img
              className="mb-1 h-5 object-contain"
              src="https://raw.githubusercontent.com/mvrdevelopment/spec/main/gdtf-mvr-logo-color.png"
              alt=""
            />
            Powered by GDTF
          </a>
          <Button
            disabled={
              !profile || !mode || busy || disabled || quantity < 1 || quantity > 64 || !Number.isInteger(quantity)
            }
            onClick={() => {
              if (!profile || !mode) return;
              void run(async () => {
                await onConfirm(profile, mode, replacement ? 1 : quantity);
                setOpen(false);
              });
            }}
          >
            {replacement ? "Review replacement" : "Review fixtures"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
