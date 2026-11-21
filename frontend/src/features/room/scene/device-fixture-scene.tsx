import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, MathUtils, Vector3, type Group, type MeshBasicMaterial } from "three";
import type { DeviceFixtureElement } from "../elements/main/fixture-elements";
import { useRoom } from "../room-context";
import { BeamLighting, beamRange } from "./beam-lighting";
import { degrees, scalar, signalColor, useFixtureSignals } from "./fixture-signals";
import { useRoomLighting } from "./lighting-context";

const hazeSignals = ["density"];
const strobeSignals = ["dimmer", "color", "rate"];
const lensOff = new Color("#303642");

function Hazer({ element }: { element: DeviceFixtureElement }) {
  const { id, fixture } = element;
  const lighting = useRoomLighting();
  const backend = useFixtureSignals(id, hazeSignals);
  const previewDensity = useRoom().previewLighting(id, "density");
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
    return () => {
      lighting.removeHaze(id);
      invalidate();
    };
  }, [lighting, id, invalidate]);
  useEffect(() => invalidate(), [fixture, previewDensity, invalidate]);
  useFrame(() => {
    lighting.setHaze(
      id,
      fixture.intensity * (previewDensity ? 0.8 : MathUtils.clamp(scalar(backend.array(id, "density")), 0, 1)),
    );
  }, -3);
  return (
    <group
      name={`hazer:${id}`}
      position={fixture.position}
      rotation={fixture.rotation.map(degrees) as [number, number, number]}
    >
      <mesh>
        <boxGeometry args={[0.48, 0.24, 0.58]} />
        <meshStandardMaterial color="#181b23" />
      </mesh>
      <mesh position={[0, 0.025, 0.297]}>
        <planeGeometry args={[0.25, 0.09]} />
        <meshBasicMaterial color="#090a0c" />
      </mesh>
    </group>
  );
}

function Strobe({ element }: { element: DeviceFixtureElement }) {
  const { id, fixture } = element;
  const lighting = useRoomLighting();
  const backend = useFixtureSignals(id, strobeSignals);
  const { previewLighting } = useRoom();
  const previewDimmer = previewLighting(id, "dimmer");
  const previewRate = previewLighting(id, "rate");
  const invalidate = useThree((state) => state.invalidate);
  const group = useRef<Group>(null);
  const face = useRef<MeshBasicMaterial>(null);
  const resources = useMemo(
    () => ({
      beam: new BeamLighting(),
      origin: new Vector3(),
      direction: new Vector3(),
      offset: new Vector3(),
      color: new Color(),
    }),
    [],
  );
  useEffect(() => {
    const unmount = lighting.registerBeam(resources.beam);
    invalidate();
    return () => {
      unmount();
      invalidate();
    };
  }, [lighting, resources, invalidate]);
  useEffect(() => invalidate(), [fixture, previewDimmer, previewRate, invalidate]);
  useFrame(({ clock }) => {
    const { beam, color, direction, offset, origin } = resources;
    const dimmer = previewDimmer ? 0.1 : MathUtils.clamp(scalar(backend.array(id, "dimmer")), 0, 1);
    const rate = previewRate ? 0 : MathUtils.clamp(scalar(backend.array(id, "rate")), 0, 15);
    if (rate > 0 && dimmer > 0) invalidate();
    const on = dimmer > 0 && (!rate || (clock.elapsedTime * rate) % 1 < 0.3);
    signalColor(color, backend.array(id, "color")).multiplyScalar(on ? dimmer * fixture.intensity : 0);
    const assembly = group.current!;
    face.current!.color.copy(on ? color : lensOff);
    assembly.localToWorld(origin.set(0, 0, 0.09));
    assembly.getWorldDirection(direction);
    const range = on ? beamRange(origin, direction, offset, lighting.surfaces) + 3 : 0;
    beam.set(origin, direction, color, range, Math.PI / 4, 0.45);
  }, -2);
  return (
    <group
      ref={group}
      name={`strobe:${id}`}
      position={fixture.position}
      rotation={fixture.rotation.map(degrees) as [number, number, number]}
    >
      <mesh>
        <boxGeometry args={[0.64, 0.23, 0.16]} />
        <meshStandardMaterial color="#161922" />
      </mesh>
      <mesh position={[0, 0, 0.082]}>
        <planeGeometry args={[0.59, 0.18]} />
        <meshBasicMaterial ref={face} color={lensOff} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function DeviceFixtureScene({ element }: { element: DeviceFixtureElement }) {
  return element.kind === "hazer" ? <Hazer element={element} /> : <Strobe element={element} />;
}
