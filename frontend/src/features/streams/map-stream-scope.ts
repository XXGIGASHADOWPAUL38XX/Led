import { createContext } from "react";

type Mapping = { mapper: string; slice: number };
export const MapStreamScope = createContext<Mapping | null>(null);

export function mapStreamPort(scope: Mapping | null, nodeId: string, name: string) {
  return scope ? `@map/${JSON.stringify([scope.slice, nodeId, name])}` : name;
}
