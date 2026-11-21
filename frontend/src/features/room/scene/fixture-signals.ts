import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { Color, MathUtils, SRGBColorSpace } from "three";
import type { ArrayValue } from "@/api/protocol";
import { useRoomBackend } from "../room-runtime";

export const degrees = (value: number) => MathUtils.degToRad(value % 360);

export function scalar(value: ArrayValue | null) {
  const number = value?.shape.length === 1 && value.shape[0] === 1 ? Number(value.data[0]) : 0;
  return Number.isFinite(number) ? number : 0;
}

export function byte(value: number | bigint | undefined) {
  const number = Number(value);
  return Number.isFinite(number) ? MathUtils.clamp(number, 0, 255) : 0;
}

export function signalColor(color: Color, rgb: ArrayValue | null) {
  return rgb?.shape.length === 1 && rgb.shape[0] === 3
    ? color.setRGB(byte(rgb.data[0]) / 255, byte(rgb.data[1]) / 255, byte(rgb.data[2]) / 255, SRGBColorSpace)
    : color.setRGB(1, 1, 1);
}

export function useFixtureSignals(id: string, signals: readonly string[]) {
  const backend = useRoomBackend();
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const unsubscribers = signals.map((signal) => backend.watchArray(id, signal, invalidate));
    invalidate();
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [backend, id, invalidate, signals]);
  return backend;
}
