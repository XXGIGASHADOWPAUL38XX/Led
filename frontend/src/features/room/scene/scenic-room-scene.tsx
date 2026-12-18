import { useMemo } from "react";
import { DoubleSide } from "three";
import type { ScenicRoomElement } from "../elements/main/fixture-elements";
import { degrees } from "./fixture-signals";
import { RotatingBooth, RoundStage } from "./round-stage-scenery";

type Size = [number, number, number];

function Truss({ size }: { size: Size }) {
  const [width, height, depth] = size;
  const diagonals = useMemo(() => {
    const count = Math.max(1, Math.ceil(width / 0.58));
    const vertices: number[] = [];
    for (const z of [-depth / 2, depth / 2]) {
      for (let i = 0; i < count; i++) {
        const x = (i / count - 0.5) * width;
        const next = x + width / count;
        vertices.push(x, -height / 2, z, x, height / 2, z);
        vertices.push(x, -height / 2, z, next, height / 2, z);
        vertices.push(x, height / 2, z, next, -height / 2, z);
      }
    }
    return new Float32Array(vertices);
  }, [width, height, depth]);
  return (
    <>
      {[-height / 2, height / 2].flatMap((y) =>
        [-depth / 2, depth / 2].map((z) => (
          <mesh key={`${y}:${z}`} position={[0, y, z]}>
            <boxGeometry args={[width, 0.055, 0.055]} />
            <meshStandardMaterial color="#707582" metalness={0.35} roughness={0.55} />
          </mesh>
        )),
      )}
      <lineSegments>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[diagonals, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#575d6b" />
      </lineSegments>
    </>
  );
}

function Tent({ size: [width, height, length] }: { size: Size }) {
  const eave = height * 0.67;
  const roof = height - eave;
  const slope = Math.atan2(roof, width / 2);
  const panelWidth = Math.hypot(roof, width / 2);
  return (
    <>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[(side * width) / 4, eave + roof / 2, 0]} rotation={[0, 0, -side * slope]}>
            <boxGeometry args={[panelWidth, 0.035, length]} />
            <meshStandardMaterial color="#1a1b28" roughness={1} />
          </mesh>
          <mesh position={[(side * width) / 2, eave / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[length, eave]} />
            <meshStandardMaterial color="#151822" roughness={1} side={DoubleSide} />
          </mesh>
          {[-length / 2, 0, length / 2].map((z) => (
            <mesh key={z} position={[(side * width) / 2, eave / 2, z]}>
              <cylinderGeometry args={[0.06, 0.06, eave, 8]} />
              <meshStandardMaterial color="#666a75" />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

function PaTower({ size: [width, height, depth] }: { size: Size }) {
  return (
    <>
      <group position={[0, height / 2, -depth * 0.35]} rotation={[0, 0, Math.PI / 2]}>
        <Truss size={[height, width * 0.48, depth * 0.48]} />
      </group>
      {Array.from({ length: 7 }, (_, index) => (
        <mesh
          key={index}
          position={[0, height * 0.84 - index * 0.31, depth * 0.22 + index * 0.014]}
          rotation={[index * 0.045, 0, 0]}
        >
          <boxGeometry args={[width, 0.29, depth * 0.68]} />
          <meshStandardMaterial color={index % 2 ? "#13151b" : "#1b1e24"} roughness={0.95} />
        </mesh>
      ))}
      <mesh position={[0, 0.26, depth / 2]}>
        <boxGeometry args={[width * 1.2, 0.52, depth]} />
        <meshStandardMaterial color="#14161a" />
      </mesh>
    </>
  );
}

function LightingSpire({ size: [width, height, depth] }: { size: Size }) {
  return Array.from({ length: 8 }, (_, index) => {
    const azimuth = (index * Math.PI) / 4;
    return (
      <group key={index} rotation={[0, azimuth, 0]}>
        <group position={[0, 0, depth / 2]} rotation={[0, 0, Math.PI / 2]}>
          <Truss size={[height, width * 0.13, depth * 0.08]} />
        </group>
      </group>
    );
  });
}

export function ScenicRoomScene({ element }: { element: ScenicRoomElement }) {
  const { id, fixture } = element;
  return (
    <group
      name={`${element.kind}:${id}`}
      position={fixture.position}
      rotation={[degrees(fixture.rotation[0]), degrees(fixture.rotation[1]), degrees(fixture.rotation[2])]}
    >
      {element.kind === "truss" && <Truss size={fixture.size} />}
      {element.kind === "tent" && <Tent size={fixture.size} />}
      {element.kind === "pa_tower" && <PaTower size={fixture.size} />}
      {element.kind === "round_stage" && <RoundStage size={fixture.size} />}
      {element.kind === "lighting_spire" && <LightingSpire size={fixture.size} />}
      {element.kind === "rotating_booth" && <RotatingBooth {...fixture} />}
      {(element.kind === "dj_booth" || element.kind === "stage_deck") && (
        <mesh>
          <boxGeometry args={fixture.size} />
          <meshStandardMaterial color="#121622" roughness={0.85} />
        </mesh>
      )}
    </group>
  );
}
