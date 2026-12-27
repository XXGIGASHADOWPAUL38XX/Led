import { useFrame, useThree } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  DynamicDrawUsage,
  Euler,
  MathUtils,
  Matrix4,
  Quaternion,
  Vector3,
  type InstancedMesh,
  type LineSegments,
} from "three";
import { BeamPreviewContext } from "../beam-preview-context";
import type { OpticalFixtureElement } from "../elements/main/fixture-elements";
import { useRoom } from "../room-context";
import { useRoomBackend } from "../room-runtime";
import { beamRange } from "./beam-lighting";
import { useRoomLighting } from "./lighting-context";
import { degrees, scalar, signalColor } from "./fixture-signals";

const ports = ["pan", "tilt", "dimmer", "color", "pattern", "spread"] as const;
const scanSamples = 9;
const housingDepth = 0.7112;
const previewColors = ["#6e35ff", "#0abaff", "#ff178f", "#22ff94"].map((value) => new Color(value));

export function PrismLaserBatch({ elements }: { elements: readonly OpticalFixtureElement[] }) {
  const backend = useRoomBackend();
  const { previewLighting, auditorium, environment } = useRoom();
  const lighting = useRoomLighting();
  const hallRange = auditorium && environment === "indoor" ? Math.hypot(auditorium.width, auditorium.depth, auditorium.height) : 0;
  const test = useContext(BeamPreviewContext)?.preview;
  const invalidate = useThree((state) => state.invalidate);
  const housing = useRef<InstancedMesh>(null);
  const rays = useRef<LineSegments>(null);
  const mounts = useMemo(
    () =>
      elements.map(({ fixture, id }, index) => {
        const [pitch, yaw, roll] = fixture.rotation;
        const rotation = new Quaternion().setFromEuler(new Euler(degrees(pitch), degrees(yaw), degrees(roll)));
        const position = new Vector3(...fixture.position);
        return {
          id,
          intensity: fixture.intensity,
          rotation,
          position,
          origin: new Vector3(0, 0, housingDepth / 2).applyQuaternion(rotation).add(position),
          previewColor: previewColors[index % previewColors.length],
        };
      }),
    [elements],
  );
  const { positions, colors, direction, end, offset, color, sweep, aim } = useMemo(
    () => ({
      positions: new Float32Array(elements.length * scanSamples * 6),
      colors: new Float32Array(elements.length * scanSamples * 6),
      direction: new Vector3(),
      end: new Vector3(),
      offset: new Vector3(),
      color: new Color(),
      sweep: new Euler(0, 0, 0, "YXZ"),
      aim: new Quaternion(),
    }),
    [elements.length],
  );

  useEffect(() => {
    const mesh = housing.current!;
    const matrix = new Matrix4();
    const scale = new Vector3(1, 1, 1);
    mounts.forEach(({ position, rotation }, index) =>
      mesh.setMatrixAt(index, matrix.compose(position, rotation, scale)),
    );
    mesh.instanceMatrix.needsUpdate = true;

    const unsubscribers = mounts.flatMap(({ id }) => ports.map((port) => backend.watchArray(id, port, invalidate)));
    invalidate();
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [backend, invalidate, mounts]);
  useEffect(() => invalidate(), [invalidate, previewLighting, test]);

  useFrame(() => {
    const geometry = rays.current!.geometry;
    const vertices = geometry.getAttribute("position");
    const rgb = geometry.getAttribute("color");
    let count = 0;
    for (const { id, intensity, origin, rotation, previewColor } of mounts) {
      const testing = test?.id === id;
      const preview = previewLighting(id, "dimmer");
      const brightness = testing ? 1 : preview ? 0.75 : MathUtils.clamp(scalar(backend.array(id, "dimmer")), 0, 1);
      if (brightness * intensity <= 0) continue;
      if (previewLighting(id, "color") && !testing) color.copy(previewColor);
      else signalColor(color, backend.array(id, "color"));
      color.multiplyScalar(brightness * intensity);
      const pan = testing ? test.pan : scalar(backend.array(id, "pan"));
      const tilt = testing ? test.tilt : scalar(backend.array(id, "tilt"));
      aim.setFromEuler(sweep.set(degrees(tilt), degrees(pan), 0)).premultiply(rotation);
      const pattern = previewLighting(id, "pattern")
        ? 1
        : MathUtils.clamp(Math.round(scalar(backend.array(id, "pattern"))), 0, 2);
      const spreadInput = backend.array(id, "spread");
      const halfSpread = Math.tan(degrees(MathUtils.clamp(spreadInput ? scalar(spreadInput) : 24, 0, 100) / 2));
      const samples = pattern && halfSpread > 0 ? scanSamples : 1;
      for (let ray = 0; ray < samples; ray++) {
        const azimuth = (ray / scanSamples) * Math.PI * 2;
        const x = samples === 1 ? 0 : pattern === 1 ? (ray / (scanSamples - 1)) * 2 - 1 : Math.cos(azimuth);
        direction
          .set(x * halfSpread, pattern === 2 ? Math.sin(azimuth) * halfSpread : 0, 1)
          .normalize()
          .applyQuaternion(aim);
        const length = hallRange
          ? beamRange(origin, direction, offset, lighting.surfaces, hallRange)
          : direction.y < 0 ? Math.min(42, -origin.y / direction.y) : 42;
        end.copy(origin).addScaledVector(direction, Math.max(0, length));
        vertices.setXYZ(count, origin.x, origin.y, origin.z);
        vertices.setXYZ(count + 1, end.x, end.y, end.z);
        rgb.setXYZ(count, color.r, color.g, color.b);
        rgb.setXYZ(count + 1, color.r * 0.36, color.g * 0.36, color.b * 0.36);
        count += 2;
      }
    }
    geometry.setDrawRange(0, count);
    vertices.needsUpdate = true;
    rgb.needsUpdate = true;
  });

  return (
    <group name="lightwave-prism-60w-array">
      <instancedMesh
        key={elements.length}
        ref={housing}
        args={[undefined, undefined, elements.length]}
        frustumCulled={false}
      >
        <boxGeometry args={[0.4064, 0.1905, housingDepth]} />
        <meshStandardMaterial color="#20242c" roughness={0.75} />
      </instancedMesh>
      <lineSegments ref={rays} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} usage={DynamicDrawUsage} />
          <bufferAttribute attach="attributes-color" args={[colors, 3]} usage={DynamicDrawUsage} />
        </bufferGeometry>
        <lineBasicMaterial
          vertexColors
          transparent
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </lineSegments>
    </group>
  );
}
