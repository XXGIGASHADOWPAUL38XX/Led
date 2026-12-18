import { useEffect, useMemo } from "react";
import { DoubleSide } from "three";
import { useRoomLighting } from "./lighting-context";
import { surfaceGeometry, type RoomSurface } from "./room-surfaces";

const surfaceLightResponse: Readonly<Record<string, number>> = {
  floor: 2,
  "stage-top": 4,
  back: 4,
  left: 4,
  right: 4,
};

function Surface({ surface, index }: { surface: RoomSurface; index: number }) {
  const lighting = useRoomLighting();
  const geometry = useMemo(() => surfaceGeometry(surface, index), [surface, index]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const lightMap = lighting.target.texture;
  return (
    <mesh
      name={`room-surface:${surface.id}`}
      geometry={geometry}
      position={surface.position}
      rotation={surface.rotation}
    >
      <meshStandardMaterial
        color={surface.color}
        roughness={0.9}
        side={DoubleSide}
        lightMap={lightMap}
        lightMapIntensity={surfaceLightResponse[surface.id] ?? 1}
      />
    </mesh>
  );
}

export function RoomSurfacesScene({ surfaces }: { surfaces: readonly RoomSurface[] }) {
  return surfaces.map((surface, index) =>
    surface.hidden ? null : <Surface key={surface.id} surface={surface} index={index} />,
  );
}
