import { createContext } from "react";
import { useRequiredContext } from "@/lib/react/use-required-context";
import type { RoomSceneElement } from "./element-registry";
import type { ShowRoom } from "@/api/sequencer";

export const RoomContext = createContext<{
  elements: readonly RoomSceneElement[];
  environment: ShowRoom["environment"];
  auditorium?: ShowRoom["auditorium"];
  previewLighting: (fixtureId: string, input: string) => boolean;
} | null>(null);

export const RoomEditorContext = createContext<{
  room: ShowRoom | undefined;
  visibleFixtures: ReadonlySet<string>;
  saving: boolean;
  save: (edit: (room: ShowRoom) => ShowRoom) => Promise<unknown>;
} | null>(null);

export const useRoom = () => useRequiredContext(RoomContext, "useRoom");
export const useRoomEditor = () => useRequiredContext(RoomEditorContext, "useRoomEditor");
