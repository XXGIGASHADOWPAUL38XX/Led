import { useEffect, useMemo } from "react";
import { DoubleSide } from "three";
import { useRoomLighting } from "./lighting-context";
import { lightGridSize, surfaceGeometry, type RoomSurface } from "./room-surfaces";

const surfaceLightResponse: Readonly<Record<string, number>> = {
  floor: 2,
  "stage-top": 4,
  back: 4,
  left: 4,
  right: 4,
};

function Surface({ surface, index, gridSize }: { surface: RoomSurface; index: number; gridSize: number }) {
  const lighting = useRoomLighting();
  const geometry = useMemo(() => surfaceGeometry(surface, index, gridSize), [surface, index, gridSize]);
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
  const gridSize = lightGridSize(surfaces.length);
  return surfaces.map((surface, index) =>
    surface.hidden ? null : <Surface key={surface.id} surface={surface} index={index} gridSize={gridSize} />,
  );
}
