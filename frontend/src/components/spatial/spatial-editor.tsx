import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Vector3 } from "three";
import { useMemo, type ReactNode } from "react";

export type SpatialPoint = [number, number, number];

export function SpatialEditor({
  center,
  radius,
  children,
}: {
  center: SpatialPoint;
  radius: number;
  children: ReactNode;
}) {
  const [x, y, z] = center;
  const camera = useMemo(
    () => ({
      position: new Vector3(1, 0.7, -1.3)
        .setLength(radius * 2.8)
        .add(new Vector3(x, y, z))
        .toArray(),
      fov: 47,
      near: Math.max(0.001, radius / 1000),
      far: radius * 30,
    }),
    [x, y, z, radius],
  );
  return (
    <div className="nodrag nopan nowheel h-[min(48vh,420px)] min-h-56 overflow-hidden rounded-md border border-border">
      <Canvas
        dpr={1}
        frameloop="demand"
        camera={camera}
        fallback={<p className="p-3 text-xs">WebGL is unavailable. Use the coordinate fields to edit the path.</p>}
      >
        <color attach="background" args={["#11131b"]} />
        <OrbitControls
          makeDefault
          target={center}
          enableDamping={false}
          minDistance={radius / 30}
          maxDistance={radius * 10}
        />
        {children}
      </Canvas>
    </div>
  );
}
