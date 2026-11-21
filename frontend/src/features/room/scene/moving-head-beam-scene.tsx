import { useFrame, useThree } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  MathUtils,
  Vector3,
  type Group,
  type MeshBasicMaterial,
} from "three";
import { BeamPreviewContext } from "../beam-preview-context";
import type { OpticalFixtureElement } from "../elements/main/fixture-elements";
import { useRoom } from "../room-context";
import { degrees as angle, scalar, signalColor, useFixtureSignals } from "./fixture-signals";
import { BeamLighting, beamRange } from "./beam-lighting";
import { useRoomLighting } from "./lighting-context";

const signals = ["pan", "tilt", "dimmer", "color"] as const;
const spotSignals = [...signals, "gobo"];
const previewColors = ["#91a3ff", "#44b1ff", "#ff6560", "#d08dff"].map((value) => new Color(value));
const laserRays = [-3, -2, -1, 1, 2, 3];

const hazeVertex = `
varying float along;
varying vec3 viewDirection;
varying vec3 viewNormal;
void main() {
  along = position.z;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  viewDirection = -view.xyz;
  viewNormal = normalMatrix * normal;
  gl_Position = projectionMatrix * view;
}`;

const hazeFragment = `
uniform vec3 energy;
uniform float hazeDensity;
varying float along;
varying vec3 viewDirection;
varying vec3 viewNormal;
void main() {
  float edge = abs(dot(normalize(viewNormal), normalize(viewDirection)));
  float edgeFalloff = smoothstep(0.015, 0.8, edge);
  float distanceFalloff = (1.0 - 0.64 * along) * (1.0 - smoothstep(0.8, 1.0, along));
  float opacity = edgeFalloff * distanceFalloff;
  gl_FragColor = vec4(energy, opacity * hazeDensity);
}`;

class BeamHaze {
  readonly uniforms = { energy: { value: new Color() }, hazeDensity: { value: 0.23 } };

  update(color: Color, density: number) {
    this.uniforms.energy.value.copy(color);
    this.uniforms.hazeDensity.value = density;
  }
}

export function MovingHeadBeamScene({ element }: { element: OpticalFixtureElement }) {
  const { fixture, id } = element;
  const { previewLighting } = useRoom();
  const isSpot = fixture.kind === "moving_head_spot";
  const isWash = fixture.kind === "moving_head_wash";
  const isLaser = fixture.kind === "laser_projector";
  const previewPan = previewLighting(id, "pan");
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
    const geometry = new CylinderGeometry(1, 0.16, 1, 24, 1, true);
    geometry.rotateX(Math.PI / 2).translate(0, 0, 0.5);
    return {
      geometry,
      beam: new BeamLighting(),
      origin: new Vector3(),
      direction: new Vector3(),
      offset: new Vector3(),
      color: new Color(),
      appearance: new BeamHaze(),
    };
  }, []);
  useEffect(() => () => resources.geometry.dispose(), [resources]);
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
    const { beam, color, direction, offset, origin, appearance } = resources;
    const pan = previewPan ? -fixture.position[0] * 2 : scalar(backend.array(id, "pan"));
    yoke.current!.rotation.y = angle(test?.pan ?? pan);
    assembly.rotation.x = angle(test?.tilt ?? (previewTilt ? 0 : scalar(backend.array(id, "tilt"))));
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
    haze.visible = color.r > 0 || color.g > 0 || color.b > 0;
    lens.current!.color.copy(haze.visible ? color : unlitLens);
    if (!haze.visible) {
      if (beam.energy.r || beam.energy.g || beam.energy.b) beam.set(beam.origin, beam.direction, color, 0, 0);
      return;
    }
    assembly.localToWorld(origin.set(0, 0, 0.32));
    assembly.getWorldDirection(direction);
    const distance = beamRange(origin, direction, offset, roomLighting.surfaces);
    const halfWidth = angle(fixture.beamWidth) / 2;
    const radius = distance * Math.tan(halfWidth);
    for (const ray of haze.children) ray.scale.set(radius, radius, distance);
    appearance.update(color, roomLighting.hazeDensity * (isLaser ? 2.2 : isWash ? 0.12 : isSpot ? 0.5 : 1));
    const gobo = isSpot ? (previewGobo ? 1 : MathUtils.clamp(Math.round(scalar(backend.array(id, "gobo"))), 0, 2)) : 0;
    if (isWash) color.multiplyScalar(0.35);
    beam.set(origin, direction, color, distance + radius, halfWidth, isWash ? 0.35 : 0.72, gobo);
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
            {(isLaser ? [0, ...laserRays] : [0]).map((ray) => (
              <mesh key={ray} geometry={resources.geometry} rotation={[0, angle(ray * 3.5), 0]}>
                <shaderMaterial
                  uniforms={resources.appearance.uniforms}
                  vertexShader={hazeVertex}
                  fragmentShader={hazeFragment}
                  transparent
                  depthWrite={false}
                  side={DoubleSide}
                  forceSinglePass
                  toneMapped={false}
                  blending={AdditiveBlending}
                />
              </mesh>
            ))}
          </group>
        </group>
      </group>
    </group>
  );
}

const unlitLens = new Color("#151822");
