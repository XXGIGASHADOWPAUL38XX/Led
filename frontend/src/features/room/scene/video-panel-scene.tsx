import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Vector3, type Group } from "three";
import type { VideoPanelElement } from "../elements/main/fixture-elements";
import { useRoom } from "../room-context";
import { BeamLighting, beamRange } from "./beam-lighting";
import { degrees, useFixtureSignals } from "./fixture-signals";
import { useRoomLighting } from "./lighting-context";
import { VideoPanelTexture } from "./video-panel-texture";

const signals = ["pixels"];

export function VideoPanelScene({ element }: { element: VideoPanelElement }) {
  const { id, fixture } = element;
  const { rows, columns, size } = fixture;
  const backend = useFixtureSignals(id, signals);
  const previewPixels = useRoom().previewLighting(id, "pixels");
  const invalidate = useThree((state) => state.invalidate);
  const lighting = useRoomLighting();
  const group = useRef<Group>(null);
  const resources = useMemo(
    () => ({
      display: new VideoPanelTexture(rows, columns),
      beam: new BeamLighting(),
      origin: new Vector3(),
      direction: new Vector3(),
      offset: new Vector3(),
    }),
    [columns, rows],
  );
  useEffect(() => {
    const unregister = lighting.registerBeam(resources.beam);
    return () => {
      unregister();
      resources.display.dispose();
      invalidate();
    };
  }, [invalidate, lighting, resources]);
  useEffect(() => invalidate(), [fixture, previewPixels, invalidate]);
  useFrame(() => {
    const { beam, direction, origin, offset, display } = resources;
    display.update(previewPixels ? null : backend.array(id, "pixels"), previewPixels, fixture.position[0]);
    const panel = group.current!;
    panel.localToWorld(origin.set(0, 0, size[2] / 2));
    panel.getWorldDirection(direction);
    const range = beamRange(origin, direction, offset, lighting.surfaces) + 4;
    beam.set(origin, direction, display.spill, range, Math.PI / 3, 0.4);
  }, -2);

  return (
    <group
      ref={group}
      name={`led-video-panel:${id}`}
      position={fixture.position}
      rotation={fixture.rotation.map(degrees) as [number, number, number]}
    >
      <mesh>
        <boxGeometry args={size} />
        <meshStandardMaterial color="#11131a" />
      </mesh>
      <mesh position={[0, 0, size[2] / 2 + 0.002]}>
        <planeGeometry args={[size[0], size[1]]} />
        <meshBasicMaterial map={resources.display.texture} toneMapped={false} />
      </mesh>
    </group>
  );
}
