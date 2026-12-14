import { createInstances, type PositionMesh } from "@react-three/drei";
import type { ThreeElements } from "@react-three/fiber";
import { useImperativeHandle, useMemo, useRef, type ReactNode, type Ref } from "react";
import { Color, type ColorRepresentation } from "three";

const [BodyInstances, BodyInstance] = createInstances<unknown>();
const [LensInstances, LensInstance] = createInstances<unknown>();
const nominalLensRadiance = 6;

export type LedLightHandle = {
  /** Update streamed output without a React render. The containing band schedules the frame. */
  setOutput: (color: Color, brightness: number) => void;
};
export type LedLightProps = Omit<ThreeElements["group"], "children" | "ref"> & {
  ref?: Ref<LedLightHandle>;
  color?: ColorRepresentation;
  /** Relative brightness: 0 is off, 1 is nominal. */
  brightness?: number;
  /** Lens radius in metres. The emitter faces local +Z. */
  radius?: number;
};

/** Share two draw calls per band, rather than two meshes and materials per LED. */
export function LedLightBatch({ count, children }: { count: number; children: ReactNode }) {
  return (
    <BodyInstances limit={count} range={count} frustumCulled={false}>
      <cylinderGeometry args={[1.25, 1.25, 0.5, 12]} />
      {/* Only streamed lens output produces emitter glow. */}
      <meshBasicMaterial color="#17191e" />
      <LensInstances limit={count} range={count} frustumCulled={false}>
        <sphereGeometry args={[1, 12, 8]} />
        <meshBasicMaterial toneMapped={false} />
        {children}
      </LensInstances>
    </BodyInstances>
  );
}

/** One LED inside LedLightBatch. Bloom and reflections belong to the containing scene. */
export function LedLight({ ref, color = "#ffffff", brightness = 1, radius = 0.05, ...group }: LedLightProps) {
  const lens = useRef<PositionMesh>(null);
  const radiance = useMemo(
    () => new Color(color).multiplyScalar(Math.max(0, brightness) * nominalLensRadiance),
    [color, brightness],
  );
  useImperativeHandle(
    ref,
    () => ({
      setOutput(color, brightness) {
        lens.current!.color.copy(color).multiplyScalar(Math.max(0, brightness) * nominalLensRadiance);
      },
    }),
    [],
  );
  return (
    <group name="led-light" {...group}>
      <BodyInstance rotation={[Math.PI / 2, 0, 0]} scale={radius} />
      <LensInstance
        ref={lens}
        position={[0, 0, radius * 0.35]}
        scale={[radius, radius, radius * 0.3]}
        color={radiance}
      />
    </group>
  );
}
