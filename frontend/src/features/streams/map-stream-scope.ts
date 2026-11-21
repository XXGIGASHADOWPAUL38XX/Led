import { createContext } from "react";

export const MapStreamScope = createContext<{ mapper: string; slice: number } | null>(null);
