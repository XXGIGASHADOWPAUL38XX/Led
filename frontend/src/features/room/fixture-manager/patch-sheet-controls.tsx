import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function PatchSheetControls({
  roomName,
  disabled,
  load,
  read,
}: {
  roomName: string;
  disabled: boolean;
  load: (csv: string) => Promise<void>;
  read: () => Promise<{ csv: string }>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(work: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <input
        ref={input}
        hidden
        type="file"
        accept=".csv,text/csv"
        aria-label="CSV patch sheet"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          void run(async () => {
            if (file.size > 1_000_000) throw Error("The patch sheet exceeds 1 MB.");
            await load(await file.text());
          });
        }}
      />
      <Button size="sm" variant="outline" disabled={disabled || busy} onClick={() => input.current?.click()}>
        Import patch CSV
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || busy}
        onClick={() =>
          void run(async () => {
            const { csv } = await read();
            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = `${roomName} - patch.csv`;
            link.click();
            window.requestAnimationFrame(() => URL.revokeObjectURL(url));
          })
        }
      >
        Export patch CSV
      </Button>
      {error && (
        <span role="alert" className="text-destructive self-center text-xs">
          {error}
        </span>
      )}
    </div>
  );
}
