import { TransformControls } from "@react-three/drei";
import { useRef } from "react";
import type { Group } from "three";
import type { SpatialPoint } from "./spatial-editor";

export function SpatialPointHandle({
  point,
  color,
  size,
  selected,
  onSelect,
  onChange,
}: {
  point: SpatialPoint;
  color: string;
  size: number;
  selected: boolean;
  onSelect: () => void;
  onChange: (point: SpatialPoint) => void;
}) {
  const ref = useRef<Group>(null!);
  return (
    <>
      <group ref={ref} position={point}>
        <mesh
          onPointerDown={(event) => {
            event.stopPropagation();
            onSelect();
          }}
        >
          <sphereGeometry args={[size, 12, 8]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
      {selected && (
        <TransformControls
          object={ref}
          mode="translate"
          size={0.75}
          onObjectChange={() => onChange(ref.current.position.toArray())}
        />
      )}
    </>
  );
}
