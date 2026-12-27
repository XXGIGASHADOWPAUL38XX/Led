import { useFrame, useThree } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useRef } from "react";
import { Color, Euler, MathUtils, Quaternion, Vector3, type Group, type MeshBasicMaterial } from "three";
import { BeamPreviewContext } from "../beam-preview-context";
import type { OpticalFixtureElement } from "../elements/main/fixture-elements";
import { useRoom } from "../room-context";
import { degrees as angle, scalar, signalColor, useFixtureSignals } from "./fixture-signals";
import { BeamHaze, beamHazeGeometry } from "./beam-haze";
import { BeamLighting, beamRange, laserLightRange, roomLightRange } from "./beam-lighting";
import { beamAperture, beamOptics } from "./beam-optics";
import { useRoomLighting } from "./lighting-context";

const signals = ["pan", "tilt", "dimmer", "color"] as const;
const spotSignals = [...signals, "gobo"];
const previewColors = ["#91a3ff", "#44b1ff", "#ff6560", "#d08dff"].map((value) => new Color(value));

export function MovingHeadBeamScene({ element }: { element: OpticalFixtureElement }) {
  const { fixture, id } = element;
  const { previewLighting } = useRoom();
  const isSpot = fixture.kind === "moving_head_spot";
  const isWash = fixture.kind === "moving_head_wash";
  const isLaser = fixture.kind === "laser_projector";
  const range = isLaser ? laserLightRange : roomLightRange;
  const optics = useMemo(() => beamOptics(fixture.beamWidth, fixture.kind), [fixture.beamWidth, fixture.kind]);
  const previewPan = !isLaser && previewLighting(id, "pan");
  const previewTilt = previewLighting(id, "tilt");
  const previewDimmer = previewLighting(id, "dimmer");
  const usePreviewColor = previewLighting(id, "color");
  const previewGobo = previewLighting(id, "gobo");
  const backend = useFixtureSignals(id, isSpot ? spotSignals : signals);
  const previewColor =
    previewColors[Math.abs(Math.round(fixture.position[0] * 3 + fixture.position[2])) % previewColors.length];
  const preview = useContext(BeamPreviewContext)?.preview;
  const test = preview?.id === id ? preview : null;
  const invalidate = useThree((state) => state.invalidate);
  const roomLighting = useRoomLighting();
  const yoke = useRef<Group>(null);
  const head = useRef<Group>(null);
  const shaft = useRef<Group>(null);
  const lens = useRef<MeshBasicMaterial>(null);
  const resources = useMemo(() => {
    const geometry = isWash ? null : beamHazeGeometry();
    return {
      geometry,
      beam: new BeamLighting(),
      origin: new Vector3(),
      direction: new Vector3(),
      mountRotation: new Quaternion(),
      roomAim: new Euler(0, 0, 0, "YXZ"),
      offset: new Vector3(),
      color: new Color(),
      appearance: isWash ? null : new BeamHaze(),
    };
  }, [isWash]);
  const { geometry, appearance } = resources;
  useEffect(
    () => () => {
      geometry?.dispose();
      appearance?.dispose();
    },
    [geometry, appearance],
  );
  useEffect(() => {
    const unregister = roomLighting.registerBeam(resources.beam);
    invalidate();
    return () => {
      unregister();
      invalidate();
    };
  }, [invalidate, resources, roomLighting]);
  useEffect(
    () => invalidate(),
    [fixture, test, previewPan, previewTilt, previewDimmer, usePreviewColor, previewGobo, invalidate],
  );

  useFrame(() => {
    const assembly = head.current!;
    const haze = shaft.current!;
    const { beam, color, direction, mountRotation, offset, origin, roomAim } = resources;
    const swivel = yoke.current!;
    const pan = angle(test?.pan ?? (previewPan ? -fixture.position[0] * 2 : scalar(backend.array(id, "pan"))));
    const tilt = angle(test?.tilt ?? (previewTilt ? 0 : scalar(backend.array(id, "tilt"))));
    if (isLaser) {
      // Express the desired room-space aim in the mounted fixture's local coordinates.
      swivel.getWorldQuaternion(mountRotation).invert();
      assembly.quaternion.setFromEuler(roomAim.set(tilt, pan, 0)).premultiply(mountRotation);
    } else {
      swivel.rotation.y = pan;
      assembly.rotation.x = tilt;
    }
    if (usePreviewColor && !test) color.copy(previewColor);
    else signalColor(color, test ? null : backend.array(id, "color"));
    const dimmer = test
      ? 1
      : previewDimmer
        ? isLaser
          ? 0.75
          : isWash
            ? 0.26
            : 0.18
        : MathUtils.clamp(scalar(backend.array(id, "dimmer")), 0, 1);
    color.multiplyScalar(dimmer * fixture.intensity);
    const lit = color.r > 0 || color.g > 0 || color.b > 0;
    haze.visible = lit && !isWash;
    lens.current!.color.copy(lit ? color : unlitLens);
    if (!lit) {
      if (beam.energy.r || beam.energy.g || beam.energy.b)
        beam.setProfile(beam.origin, beam.direction, color, 0, optics);
      return;
    }
    assembly.localToWorld(origin.set(0, 0, 0.32));
    assembly.getWorldDirection(direction);
    const gobo = isSpot ? (previewGobo ? 1 : MathUtils.clamp(Math.round(scalar(backend.array(id, "gobo"))), 0, 2)) : 0;
    const density = roomLighting.hazeDensity;
    if (haze.visible && appearance) {
      const distance = beamRange(origin, direction, offset, roomLighting.surfaces, range);
      const radius = beamAperture + distance * optics.slope;
      haze.scale.set(radius, radius, distance);
      appearance.update(color, optics.intensity, density, optics.outer, gobo);
    }
    beam.setProfile(origin, direction, color, range, optics, density, gobo);
  }, -2);

  return (
    <group
      name={`moving-head-beam:${id}`}
      position={fixture.position}
      rotation={[angle(fixture.rotation[0]), angle(fixture.rotation[1]), angle(fixture.rotation[2])]}
    >
      <mesh>
        <boxGeometry args={[0.58, 0.16, 0.55]} />
        <meshStandardMaterial color="#191b24" roughness={0.75} />
      </mesh>
      <group ref={yoke} position={[0, 0.34, 0]}>
        {!isLaser &&
          [-0.28, 0.28].map((x) => (
            <mesh key={x} position={[x, -0.07, 0]}>
              <boxGeometry args={[0.085, 0.35, 0.2]} />
              <meshStandardMaterial color="#262a36" roughness={0.7} />
            </mesh>
          ))}
        <group ref={head}>
          <mesh>
            <boxGeometry args={[0.47, 0.41, 0.55]} />
            <meshStandardMaterial color="#20232c" roughness={0.62} />
          </mesh>
          <mesh position={[0, 0, 0.28]}>
            <circleGeometry args={[0.15, 24]} />
            <meshBasicMaterial ref={lens} color={unlitLens} toneMapped={false} />
          </mesh>
          <group ref={shaft} position={[0, 0, 0.32]} visible={false}>
            {geometry && appearance && <mesh geometry={geometry} material={appearance} />}
          </group>
        </group>
      </group>
    </group>
  );
}

const unlitLens = new Color("#151822");
