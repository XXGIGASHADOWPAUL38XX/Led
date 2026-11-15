import { useFrame } from "@react-three/fiber";
import { useEffect, useState, type ReactNode } from "react";
import { LightingContext } from "./lighting-context";
import { RoomLighting } from "./room-lighting";

export function RoomLightingProvider({ children }: { children: ReactNode }) {
  const [lighting] = useState(() => new RoomLighting());
  useEffect(() => () => lighting.dispose(), [lighting]);
  useFrame(({ gl }) => lighting.render(gl), -1);
  return <LightingContext value={lighting}>{children}</LightingContext>;
}
