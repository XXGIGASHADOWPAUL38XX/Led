import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, Euler, Matrix4, Quaternion, Vector3, type InstancedMesh } from "three";
import type { DeviceFixtureElement } from "../elements/main/fixture-elements";
import { useRoom } from "../room-context";
import { useRoomBackend } from "../room-runtime";
import { BeamLighting, beamRange } from "./beam-lighting";
import { degrees } from "./fixture-signals";
import { useRoomLighting } from "./lighting-context";
import { blinderAmber, readBlinderLight, solIBlinderSignals } from "./sol-i-blinder-signals";

const bodyDepth = 0.185;
const lensDepth = bodyDepth / 2 + 0.001;
const lampOff = new Color("#303642");

export function SolIBlinderBatch({ elements }: { elements: readonly DeviceFixtureElement[] }) {
  const backend = useRoomBackend();
  const lighting = useRoomLighting();
  const { previewLighting } = useRoom();
  const invalidate = useThree((state) => state.invalidate);
  const body = useRef<InstancedMesh>(null);
  const lenses = useRef<InstancedMesh>(null);
  const color = useMemo(() => new Color(), []);
  const lamps = useMemo(
    () =>
      elements.map(({ id, fixture }) => {
        const position = new Vector3(...fixture.position);
        const rotation = new Quaternion().setFromEuler(new Euler(...fixture.rotation.map(degrees)));
        const direction = new Vector3(0, 0, 1).applyQuaternion(rotation);
        const origin = position.clone().addScaledVector(direction, lensDepth);
        return {
          id,
          fixture,
          rotation,
          position,
          origin,
          direction,
          beam: new BeamLighting(),
          range: beamRange(origin, direction, new Vector3(), lighting.surfaces),
        };
      }),
    [elements, lighting],
  );

  useEffect(() => {
    const matrix = new Matrix4();
    const scale = new Vector3(1, 1, 1);
    lamps.forEach(({ position, rotation, origin }, index) => {
      body.current!.setMatrixAt(index, matrix.compose(position, rotation, scale));
      lenses.current!.setMatrixAt(index, matrix.compose(origin, rotation, scale));
    });
    body.current!.instanceMatrix.needsUpdate = true;
    lenses.current!.instanceMatrix.needsUpdate = true;
    const cleanup = lamps.flatMap(({ id, beam }) => [
      ...solIBlinderSignals.map((signal) => backend.watchArray(id, signal, invalidate)),
      lighting.registerBeam(beam),
    ]);
    invalidate();
    return () => {
      cleanup.forEach((release) => release());
      invalidate();
    };
  }, [backend, lamps, lighting, invalidate]);

  useEffect(() => invalidate(), [invalidate, previewLighting]);

  useFrame(({ clock }) => {
    lamps.forEach(({ id, fixture, origin, direction, range, beam }, index) => {
      if (previewLighting(id, "dimmer") && previewLighting(id, "dmx")) {
        color.copy(blinderAmber).multiplyScalar(fixture.intensity);
      } else if (
        readBlinderLight(color, (signal) => backend.array(id, signal), fixture.intensity, clock.elapsedTime, index)
      ) {
        invalidate();
      }
      beam.set(origin, direction, color, range, degrees(42.5), 23 / 42.5);
      lenses.current!.setColorAt(index, color.r + color.g + color.b > 0 ? color : lampOff);
    });
    lenses.current!.instanceColor!.needsUpdate = true;
  });

  return (
    <group name="elation-sol-i-blinders">
      <instancedMesh
        key={elements.length}
        ref={body}
        args={[undefined, undefined, elements.length]}
        frustumCulled={false}
      >
        <boxGeometry args={[0.114, 0.114, bodyDepth]} />
        <meshStandardMaterial color="#20242c" roughness={0.7} />
      </instancedMesh>
      <instancedMesh
        key={`lenses-${elements.length}`}
        ref={lenses}
        args={[undefined, undefined, elements.length]}
        frustumCulled={false}
      >
        <circleGeometry args={[0.05, 24]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
