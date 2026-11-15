import { createContext } from "react";
import { useRequiredContext } from "@/lib/react/use-required-context";
import type { RoomLighting } from "./room-lighting";

export const LightingContext = createContext<RoomLighting | null>(null);
export const useRoomLighting = () => useRequiredContext(LightingContext, "useRoomLighting");
