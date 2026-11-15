import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, SRGBColorSpace } from "three";
import { useRoomBackend, useRoomNode } from "../room-runtime";
import type { ArrayValue } from "@/api/protocol";
import { LedLight, LedLightBatch, type LedLightHandle } from "./led-light";
import { visitLedOutputs } from "./led-output";
import { ledPointCount, type LedsBandElement } from "../elements/main/leds-band-element";
import { LedLightElement } from "../elements/sub/led-light-element";
import { BandLighting } from "./band-lighting";
import { useRoomLighting } from "./lighting-context";

type BandProps = { element: LedsBandElement };

function LiveBand({ element, count }: BandProps & { count: number }) {
  const { nodeId, position } = element;
  const backend = useRoomBackend();
  const invalidate = useThree((state) => state.invalidate);
  const lights = useRef<(LedLightHandle | null)[]>([]);
  const previous = useRef<[ArrayValue | null, ArrayValue | null]>([null, null]);
  const color = useMemo(() => new Color(), []);
  const lighting = useMemo(() => new BandLighting(count, 10), [count]);
  const roomLighting = useRoomLighting();
  useEffect(() => {
    const unregister = roomLighting.register(lighting);
    invalidate();
    return () => {
      unregister();
      lighting.dispose();
      invalidate();
    };
  }, [roomLighting, lighting, invalidate]);
  const length = 10,
    radius = Math.min(0.05, length / (count * 3));
  const children = useMemo(
    () => Array.from({ length: count }, (_, index) => new LedLightElement(index, count, length)),
    [count],
  );
  useEffect(() => {
    const offData = backend.watchArray(nodeId, "data", invalidate);
    const offBrushes = backend.watchArray(nodeId, "brushes", invalidate);
    invalidate();
    return () => {
      offData();
      offBrushes();
    };
  }, [backend, nodeId, invalidate]);
  // Update instance colors before Drei uploads their buffers; streaming never sets React state.
  useFrame(() => {
    lighting.setPlacement(element);
    const data = backend.array(nodeId, "data"),
      brushes = backend.array(nodeId, "brushes");
    if (data === previous.current[0] && brushes === previous.current[1]) return;
    visitLedOutputs(data, brushes, count, (index, red, green, blue, brightness) => {
      color.setRGB(red, green, blue, SRGBColorSpace);
      lights.current[index]!.setOutput(color, brightness);
      lighting.add(index, color.r, color.g, color.b, brightness);
    });
    lighting.commit();
    previous.current = [data, brushes];
  }, -2);
  return (
    <group name={`leds-band:${nodeId}`} position={[...position]} rotation={element.rotation}>
      <mesh position={[0, 0, -radius]}>
        <boxGeometry args={[count === 1 ? radius * 3 : length + radius * 3, radius * 2.5, 0.04]} />
        <meshBasicMaterial color="#20232b" />
      </mesh>
      <LedLightBatch count={count}>
        {children.map((child) => (
          <LedLight
            key={child.index}
            ref={(light) => {
              lights.current[child.index] = light;
            }}
            position={child.position}
            radius={child.radius}
            brightness={0}
          />
        ))}
      </LedLightBatch>
    </group>
  );
}

export function LedsBandScene({ element }: BandProps) {
  const node = useRoomNode(element.nodeId);
  if (!node) return null;
  const count = ledPointCount(node);
  return <LiveBand key={count} element={element} count={count} />;
}
