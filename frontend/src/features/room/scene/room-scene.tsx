import { OrbitControls } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { roomElementRegistry } from "../element-registry";
import { useRoom } from "../room-context";
import { RoomLightingProvider } from "./room-lighting-provider";
import { RoomSurfacesScene } from "./room-surfaces-scene";

/** Venue dimensions and band placement are in metres. */
export function RoomScene() {
  const { elements } = useRoom();
  return (
    <RoomLightingProvider>
      <color attach="background" args={["#080a10"]} />
      <fog attach="fog" args={["#080a10", 18, 45]} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[5, 10, 8]} intensity={0.8} />
      <RoomSurfacesScene />
      {elements.map((element) => {
        const Scene = roomElementRegistry[element.kind].Scene;
        return <Scene key={element.id} element={element} />;
      })}
      <OrbitControls
        makeDefault
        target={[0, 1.5, -2]}
        minDistance={4}
        maxDistance={40}
        maxPolarAngle={Math.PI / 2 - 0.05}
        enableDamping={false}
      />
      <EffectComposer multisampling={0}>
        <Bloom luminanceThreshold={1} mipmapBlur intensity={0.8} />
      </EffectComposer>
    </RoomLightingProvider>
  );
}
