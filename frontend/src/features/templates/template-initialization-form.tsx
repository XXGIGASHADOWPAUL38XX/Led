import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@/api/client";
import { useBackend } from "@/api/backend-context";
import type { NodePlayerContext } from "@/api/node-document";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { RoomOption } from "@/features/assets/asset-save-form";

export function TemplateInitializationForm({
  rooms,
  initialRoomId,
  disabled,
  onCancel,
  onInit,
}: {
  rooms: readonly RoomOption[];
  initialRoomId: string;
  disabled: boolean;
  onCancel: () => void;
  onInit: (room: RoomOption, context: NodePlayerContext) => void;
}) {
  const backend = useBackend();
  const players = useQuery({
    queryKey: ["player-instances"],
    queryFn: () => unwrap(backend.http.GET("/api/v1/sequencer/player-instances")),
  });
  const [selection, select] = useState("");
  const [roomId, setRoom] = useState(initialRoomId);
  const items = (players.data ?? []).map((player) => ({
    ...player,
    key: player.playerId ? `saved:${player.playerId}` : `current:${player.roomId}`,
  }));
  const player = items.find(({ key }) => key === selection);
  const room = rooms.find(({ id }) => id === (selection === "room-only" ? roomId : player?.roomId));
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (room && !disabled)
          onInit(room, { playerId: player?.playerId ?? undefined, roomOnly: selection === "room-only" });
      }}
    >
      <div className="space-y-1">
        <label id="init-player-label" className="text-xs">
          Player for playback and offline analysis
        </label>
        <Select value={selection} onValueChange={select} disabled={disabled}>
          <SelectTrigger aria-labelledby="init-player-label" className="w-full">
            <SelectValue placeholder="Choose a player" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="room-only">Room only</SelectItem>
            {items.map(({ name, key, roomId, playerId }) => (
              <SelectItem key={key} value={key}>
                {name} · {rooms.find(({ id }) => id === roomId)?.name ?? roomId}
                {!playerId && " (current)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {players.error && (
          <p role="alert" className="text-destructive text-xs">
            {players.error.message}
          </p>
        )}
      </div>
      {selection === "room-only" ? (
        <div className="space-y-1">
          <label id="init-room-label" className="text-xs">
            Room
          </label>
          <Select value={roomId} onValueChange={setRoom} disabled={disabled}>
            <SelectTrigger aria-labelledby="init-room-label" className="w-full">
              <SelectValue placeholder="Choose a room" />
            </SelectTrigger>
            <SelectContent>
              {rooms.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        room && (
          <p className="text-xs">
            Room <span className="text-muted-foreground">{room.name}</span>
          </p>
        )
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={disabled || !room}>
          Init template
        </Button>
        <Button type="button" variant="outline" disabled={disabled} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
