import { createContext, useContext } from "react";
import { useBackend } from "@/api/backend-context";
import type { RoomRuntime } from "@/api/room-runtime";

export const RoomRuntimeContext = createContext<RoomRuntime | null>(null);
export function useRoomBackend() {
  const backend = useBackend();
  const runtime = useContext(RoomRuntimeContext);
  return runtime ?? backend;
}
