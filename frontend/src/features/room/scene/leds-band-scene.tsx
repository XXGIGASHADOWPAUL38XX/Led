import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, SRGBColorSpace } from "three";
import { useRoom } from "../room-context";
import { useRoomBackend } from "../room-runtime";
import type { ArrayValue } from "@/api/protocol";
import { LedLight, LedLightBatch, type LedLightHandle } from "./led-light";
import { visitLedOutputs } from "./led-output";
import type { LedsBandElement } from "../elements/main/leds-band-element";
import { LedLightElement } from "../elements/sub/led-light-element";
import { BandLighting } from "./band-lighting";
import { useRoomLighting } from "./lighting-context";

type BandProps = { element: LedsBandElement };

function LiveBand({ element, count }: BandProps & { count: number }) {
  const { nodeId, position, length } = element;
  const { previewLighting } = useRoom();
  const previewData = previewLighting(nodeId, "data");
  const previewBrushes = previewLighting(nodeId, "brushes");
  const backend = useRoomBackend();
  const invalidate = useThree((state) => state.invalidate);
  const lights = useRef<(LedLightHandle | null)[]>([]);
  const previous = useRef<[ArrayValue | null, ArrayValue | null]>([null, null]);
  const color = useMemo(() => new Color(), []);
  const lighting = useMemo(() => new BandLighting(count, length), [count, length]);
  const preview = useMemo<[ArrayValue, ArrayValue]>(() => {
    const brightness = new Float32Array(count).fill(0.48);
    const brushes = new Uint8Array(count * 4);
    for (let index = 0; index < count; index++) brushes.set([255, 170, 85, 255], index * 4);
    return [
      { dtype: "<f4", shape: [count], data: brightness },
      { dtype: "|u1", shape: [count, 4], data: brushes },
    ];
  }, [count]);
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
  const radius = Math.min(0.05, length / (count * 3));
  const children = useMemo(
    () => Array.from({ length: count }, (_, index) => new LedLightElement(index, count, length)),
    [count, length],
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
  useEffect(() => invalidate(), [element, previewData, previewBrushes, invalidate]);
  // Update instance colors before Drei uploads their buffers; streaming never sets React state.
  useFrame(() => {
    lighting.setPlacement(element);
    const data = previewData ? preview[0] : backend.array(nodeId, "data"),
      brushes = previewBrushes ? preview[1] : backend.array(nodeId, "brushes");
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
  return <LiveBand key={`${element.count}:${element.length}`} element={element} count={element.count} />;
}
