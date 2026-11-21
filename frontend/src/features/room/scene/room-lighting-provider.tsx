import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useState, type ReactNode } from "react";
import { LightingContext } from "./lighting-context";
import { RoomLighting } from "./room-lighting";
import type { RoomSurface } from "./room-surfaces";

export function RoomLightingProvider({
  children,
  surfaces,
}: {
  children: ReactNode;
  surfaces: readonly RoomSurface[];
}) {
  const [lighting] = useState(() => new RoomLighting(surfaces));
  useEffect(() => () => lighting.dispose(), [lighting]);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    lighting.setSurfaces(surfaces);
    invalidate();
  }, [lighting, surfaces, invalidate]);
  useFrame(({ gl }) => lighting.render(gl), -1);
  return <LightingContext value={lighting}>{children}</LightingContext>;
}
