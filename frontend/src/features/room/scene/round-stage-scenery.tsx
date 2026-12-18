import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Group } from "three";
import type { Scenery } from "../elements/main/fixture-elements";
import { degrees } from "./fixture-signals";

type Size = Scenery["size"];

function RoundPlatform({ size, color }: { size: Size; color: string }) {
  const [width, height, depth] = size;
  return (
    <mesh scale={[width, height, depth]}>
      <cylinderGeometry args={[0.5, 0.5, 1, 48]} />
      <meshStandardMaterial color={color} roughness={0.85} />
    </mesh>
  );
}

export function RoundStage({ size }: { size: Size }) {
  return <RoundPlatform size={size} color="#181b23" />;
}

export function RotatingBooth({ size, rotationSpeed }: Pick<Scenery, "size" | "rotationSpeed">) {
  const spin = useRef<Group>(null);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => invalidate(), [rotationSpeed, invalidate]);
  useFrame((_, delta) => {
    if (!rotationSpeed) return;
    spin.current!.rotation.y =
      (spin.current!.rotation.y + degrees(rotationSpeed) * Math.min(delta, 0.1)) % (2 * Math.PI);
    invalidate();
  });
  const [width, height, depth] = size;
  return (
    <group ref={spin}>
      <RoundPlatform size={[width, height / 3, depth]} color="#252a35" />
      <mesh position={[0, height / 3, depth * 0.18]}>
        <boxGeometry args={[width * 0.65, (2 * height) / 3, depth * 0.3]} />
        <meshStandardMaterial color="#414956" roughness={0.7} />
      </mesh>
    </group>
  );
}
