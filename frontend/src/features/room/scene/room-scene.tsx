import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { RoomElementView } from "../room-element-view";
import { useMemo } from "react";
import { useRoom } from "../room-context";
import { RoomLightingProvider } from "./room-lighting-provider";
import { PrismLaserBatch } from "./prism-laser-batch";
import { SolIBlinderBatch } from "./sol-i-blinder-batch";
import { auditoriumSurfaces, openAirSurfaces, roomSurfaceLayout } from "./room-surfaces";
import { AuditoriumBalconies } from "./auditorium-balconies";
import { RoomSurfacesScene } from "./room-surfaces-scene";

/** Venue dimensions and band placement are in metres. */
export function RoomScene() {
  const { elements, environment, auditorium: indoorLayout, locatedFixture } = useRoom();
  const outdoor = environment === "outdoor";
  const auditorium = outdoor ? null : indoorLayout;
  const stage = elements.find((element) => element.family === "scenery" && element.kind === "stage_deck");
  const layout = useMemo(() => {
    if (outdoor) return openAirSurfaces;
    const surfaces = roomSurfaceLayout(stage?.family === "scenery" ? stage.fixture : undefined);
    return auditorium ? auditoriumSurfaces(auditorium, surfaces) : surfaces;
  }, [outdoor, stage, auditorium]);
  const prismLasers = useMemo(
    () =>
      elements.flatMap((element) =>
        element.family === "optical" && element.kind === "lightwave_prism_60w" ? [element] : [],
      ),
    [elements],
  );
  const blinders = useMemo(
    () =>
      elements.flatMap((element) =>
        element.family === "device" && element.kind === "elation_sol_i_blinder" ? [element] : [],
      ),
    [elements],
  );
  const halfWidth = Math.max(
    28,
    ...elements.flatMap((element) =>
      element.family === "scenery" && element.kind === "stage_deck"
        ? [Math.abs(element.fixture.position[0]) + element.fixture.size[0] / 2]
        : [],
    ),
  );
  const viewScale = halfWidth / 28;
  const tent = elements.some((element) => element.kind === "tent");
  const audienceEyeHeight = 1.65;
  const auditoriumTargetHeight = 3.6;
  const minOrbitHeight = 0.9;
  const maxPolarAngle = auditorium
    ? Math.PI / 2 + Math.asin(Math.min(1, (auditoriumTargetHeight - minOrbitHeight) / auditorium.depth))
    : Math.PI / 2 - 0.05;
  const fogRange = outdoor
    ? [50 * viewScale, 130 * viewScale]
    : auditorium
      ? [auditorium.depth * 0.75, auditorium.depth * 1.75]
      : [18, 45];

  return (
    <RoomLightingProvider surfaces={layout}>
      {outdoor ? (
        <PerspectiveCamera
          makeDefault
          position={[28, 14 * viewScale, 33 * viewScale]}
          fov={54}
          near={0.1}
          far={160 * viewScale}
        />
      ) : auditorium ? (
        <PerspectiveCamera
          makeDefault
          position={[0, audienceEyeHeight, auditorium.depth * 0.41]}
          fov={56}
          near={0.1}
          far={150}
        />
      ) : (
        tent && <PerspectiveCamera makeDefault position={[0, 3.3, 11.8]} fov={52} near={0.1} far={80} />
      )}
      <color attach="background" args={["#080a10"]} />
      <fog attach="fog" args={["#080a10", fogRange[0], fogRange[1]]} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[5, 10, 8]} intensity={0.8} />
      <RoomSurfacesScene surfaces={layout} />
      {auditorium && <AuditoriumBalconies layout={auditorium} />}
      {elements.map((element) =>
        (element.id === stage?.id && !outdoor) ||
        element.kind === "lightwave_prism_60w" ||
        element.kind === "elation_sol_i_blinder" ? null : (
          <RoomElementView key={element.id} element={element} view="Scene" />
        ),
      )}
      {prismLasers.length > 0 && <PrismLaserBatch elements={prismLasers} />}
      {blinders.length > 0 && <SolIBlinderBatch elements={blinders} />}
      {locatedFixture && (
        <mesh position={locatedFixture}>
          <sphereGeometry args={[0.5, 16, 16]} />
          <meshBasicMaterial color="#a78bfa" wireframe depthTest={false} transparent opacity={0.75} />
        </mesh>
      )}
      <OrbitControls
        makeDefault
        target={
          outdoor
            ? [0, 9, 0]
            : auditorium
              ? [0, auditoriumTargetHeight, -auditorium.depth * 0.37]
              : tent
                ? [0, 2.5, -6]
                : [0, 1.5, -2]
        }
        minDistance={4}
        maxDistance={outdoor ? 100 * viewScale : (auditorium?.depth ?? 40)}
        maxPolarAngle={maxPolarAngle}
        enableDamping={false}
      />
      <EffectComposer multisampling={0}>
        <Bloom luminanceThreshold={1} mipmapBlur intensity={0.8} />
      </EffectComposer>
    </RoomLightingProvider>
  );
}
