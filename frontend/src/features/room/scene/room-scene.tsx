import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { RoomElementView } from "../room-element-view";
import { useMemo } from "react";
import { useRoom } from "../room-context";
import { RoomLightingProvider } from "./room-lighting-provider";
import { PrismLaserBatch } from "./prism-laser-batch";
import { openAirSurfaces, roomSurfaceLayout } from "./room-surfaces";
import { RoomSurfacesScene } from "./room-surfaces-scene";

/** Venue dimensions and band placement are in metres. */
export function RoomScene() {
  const { elements, environment } = useRoom();
  const outdoor = environment === "outdoor";
  const stage = elements.find((element) => element.family === "scenery" && element.kind === "stage_deck");
  const layout = useMemo(
    () => (outdoor ? openAirSurfaces : roomSurfaceLayout(stage?.family === "scenery" ? stage.fixture : undefined)),
    [outdoor, stage],
  );
  const prismLasers = useMemo(
    () =>
      elements.flatMap((element) =>
        element.family === "optical" && element.kind === "lightwave_prism_60w" ? [element] : [],
      ),
    [elements],
  );
  const tent = elements.some((element) => element.kind === "tent");
  return (
    <RoomLightingProvider surfaces={layout}>
      {outdoor ? (
        <PerspectiveCamera makeDefault position={[28, 14, 33]} fov={54} near={0.1} far={160} />
      ) : (
        tent && <PerspectiveCamera makeDefault position={[0, 3.3, 11.8]} fov={52} near={0.1} far={80} />
      )}
      <color attach="background" args={["#080a10"]} />
      <fog attach="fog" args={["#080a10", ...(outdoor ? ([50, 130] as const) : ([18, 45] as const))]} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[5, 10, 8]} intensity={0.8} />
      <RoomSurfacesScene surfaces={layout} />
      {elements.map((element) =>
        (element.id === stage?.id && !outdoor) || element.kind === "lightwave_prism_60w" ? null : (
          <RoomElementView key={element.id} element={element} view="Scene" />
        ),
      )}
      {prismLasers.length > 0 && <PrismLaserBatch elements={prismLasers} />}
      <OrbitControls
        makeDefault
        target={outdoor ? [0, 9, 0] : tent ? [0, 2.5, -6] : [0, 1.5, -2]}
        minDistance={4}
        maxDistance={outdoor ? 100 : 40}
        maxPolarAngle={Math.PI / 2 - 0.05}
        enableDamping={false}
      />
      <EffectComposer multisampling={0}>
        <Bloom luminanceThreshold={1} mipmapBlur intensity={0.8} />
      </EffectComposer>
    </RoomLightingProvider>
  );
}
