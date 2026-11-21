import { MeshReflectorMaterial } from "@react-three/drei";
import { useEffect, useMemo } from "react";
import { DoubleSide } from "three";
import { useRoomLighting } from "./lighting-context";
import { surfaceGeometry, type RoomSurface } from "./room-surfaces";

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
      {surface.id === "floor" ? (
        <MeshReflectorMaterial
          resolution={256}
          blur={[128, 128]}
          mixBlur={1}
          mixStrength={0.6}
          color={surface.color}
          metalness={0.3}
          roughness={0.7}
          lightMap={lightMap}
        />
      ) : (
        <meshStandardMaterial color={surface.color} roughness={0.9} side={DoubleSide} lightMap={lightMap} />
      )}
    </mesh>
  );
}

export function RoomSurfacesScene({ surfaces }: { surfaces: readonly RoomSurface[] }) {
  return surfaces.map((surface, index) => <Surface key={surface.id} surface={surface} index={index} />);
}
