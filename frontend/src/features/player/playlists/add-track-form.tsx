import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AddTrackForm({ busy, add }: { busy: boolean; add: (file: File) => Promise<boolean> }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const oversized = file !== null && file.size > 50_000_000;
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (file && !oversized && !busy) void add(file);
      }}
    >
      <label className="block text-xs" htmlFor={id}>
        Audio file
      </label>
      <Input
        id={id}
        type="file"
        accept="audio/*,.wav,.flac,.mp3,.ogg"
        required
        disabled={busy}
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
      />
      <p className="text-xs text-muted-foreground">Upload an audio file you have permission to store.</p>
      {oversized && (
        <p role="alert" className="text-destructive text-xs">
          Choose a file up to 50 MB.
        </p>
      )}
      <Button type="submit" disabled={busy || oversized || !file} loading={busy}>
        Upload track
      </Button>
    </form>
  );
}
