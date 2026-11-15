import { createContext } from "react";
import { useRequiredContext } from "@/lib/react/use-required-context";
import type { LedsBandElement } from "./elements/main/leds-band-element";

export const RoomContext = createContext<{
  elements: readonly LedsBandElement[];
  update: (element: LedsBandElement) => void;
} | null>(null);

export const useRoom = () => useRequiredContext(RoomContext, "useRoom");
