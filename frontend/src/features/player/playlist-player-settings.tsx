import { useId, useState } from "react";
import type { PlayerInstance } from "@/api/sequencer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** The owning player edits settings; node forms receive read-only descriptors. */
export function PlaylistPlayerSettings({
  source,
  disabled,
  onSave,
}: {
  source: PlayerInstance | null;
  disabled: boolean;
  onSave: (source: PlayerInstance) => Promise<boolean>;
}) {
  const id = useId();
  const [url, setUrl] = useState(source?.playlistUrl ?? "");
  const [browser, setBrowser] = useState(source?.browser ?? "chrome");
  const [profile, setProfile] = useState(source?.profile ?? "Default");
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        await onSave({
          id: source?.id ?? crypto.randomUUID(),
          playlistUrl: url.trim(),
          browser: browser.trim(),
          profile: profile.trim(),
          prefetchSeconds: source?.prefetchSeconds ?? 10,
          cache: source?.cache ?? true,
        });
      }}
    >
      <label className="block space-y-1 text-xs" htmlFor={`${id}-url`}>
        <span>Playlist URL</span>
        <Input
          id={`${id}-url`}
          type="url"
          required
          value={url}
          disabled={disabled}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      <label className="block space-y-1 text-xs" htmlFor={`${id}-browser`}>
        <span>Browser</span>
        <Input
          id={`${id}-browser`}
          required
          value={browser}
          disabled={disabled}
          onChange={(event) => setBrowser(event.target.value)}
        />
      </label>
      <label className="block space-y-1 text-xs" htmlFor={`${id}-profile`}>
        <span>Profile</span>
        <Input
          id={`${id}-profile`}
          required
          value={profile}
          disabled={disabled}
          onChange={(event) => setProfile(event.target.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        All templates use this player. Changing settings stops playback and reloads audio. Existing timeline assignments
        are retained.
      </p>
      <Button type="submit" disabled={disabled || !url.trim() || !browser.trim() || !profile.trim()}>
        {source ? "Update player" : "Create player"}
      </Button>
    </form>
  );
}
