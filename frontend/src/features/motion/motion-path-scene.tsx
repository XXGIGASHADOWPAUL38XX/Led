import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { SpatialPointHandle } from "@/components/spatial/spatial-point-handle";
import type { SpatialPoint } from "@/components/spatial/spatial-editor";
import { makeBezier, type MotionPaths } from "./motion-path";
import type { MotionEnd } from "./target-profile";

const endpointColors = { start: "#fb7185", end: "#60a5fa" };

export function MotionPathScene({
  paths,
  origins,
  targets,
  profiles,
  activeProfile,
  selected,
  radius,
  select,
  update,
}: {
  paths: MotionPaths;
  origins: readonly SpatialPoint[];
  targets: readonly SpatialPoint[];
  profiles: Record<MotionEnd, SpatialPoint[]>;
  activeProfile: MotionEnd;
  selected: { side: number; point: number };
  radius: number;
  select: (side: number, point: number) => void;
  update: (side: number, point: number, value: SpatialPoint) => void;
}) {
  const curves = useMemo(() => paths.map((path) => makeBezier(path).getPoints(48)), [paths]);
  const rays = origins.flatMap((origin, i) => (targets[i] ? [origin, targets[i]] : []));
  return (
    <>
      {paths.map((path, side) => (
        <group key={side}>
          <Line points={curves[side]} color="#c5cee1" lineWidth={1.6} />
          <Line
            points={[path[0], path[1], path[2], path[3]]}
            segments
            dashed
            color="#788096"
            dashSize={radius / 55}
            gapSize={radius / 65}
          />
          {path.map((point, index) => (
            <SpatialPointHandle
              key={index}
              point={point}
              color={index === 0 ? endpointColors.start : index === 3 ? endpointColors.end : "#c4b5fd"}
              size={radius * (index === 0 || index === 3 ? 0.018 : 0.013)}
              selected={selected.side === side && selected.point === index}
              onSelect={() => select(side, index)}
              onChange={(value) => update(side, index, value)}
            />
          ))}
        </group>
      ))}
      {rays.length > 0 && (
        <Line
          points={rays}
          segments
          dashed
          color="#a6b0c6"
          dashSize={radius / 85}
          gapSize={radius / 68}
          lineWidth={1}
        />
      )}
      {(["start", "end"] as const).map((end) => (
        <Line
          key={end}
          points={profiles[end]}
          color={endpointColors[end]}
          lineWidth={end === activeProfile ? 2.5 : 1}
        />
      ))}
      {origins.map((origin, i) => (
        <mesh key={i} position={origin}>
          <sphereGeometry args={[radius * 0.012, 8, 6]} />
          <meshBasicMaterial color="#dbe4f3" />
        </mesh>
      ))}
    </>
  );
}
