import { useMemo } from "react";
import { OpticalFixtureElement, type ProfileFixtureElement } from "../elements/main/fixture-elements";
import { MovingHeadBeamScene } from "./moving-head-beam-scene";

export function ProfileFixtureScene({ element }: { element: ProfileFixtureElement }) {
  const { fixture, roomId } = element;
  const optical = useMemo(
    () =>
      new OpticalFixtureElement(roomId, {
        id: fixture.id,
        name: fixture.name,
        position: fixture.position,
        rotation: fixture.rotation,
        kind: "moving_head_beam",
        beamWidth: fixture.mode.beam_angle ?? 12,
        intensity: 1,
      }),
    [fixture, roomId],
  );
  if (fixture.mode.controls.some(({ id }) => id === "dimmer")) return <MovingHeadBeamScene element={optical} />;
  return (
    <mesh position={fixture.position}>
      <boxGeometry args={[0.24, 0.18, 0.24]} />
      <meshStandardMaterial color="#353942" />
    </mesh>
  );
}
