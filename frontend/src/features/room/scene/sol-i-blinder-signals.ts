import { Color, MathUtils, SRGBColorSpace } from "three";
import type { ArrayValue } from "@/api/protocol";
import { byte, scalar, signalColor } from "./fixture-signals";

export const solIBlinderSignals = [
  "dimmer",
  "color",
  "lime",
  "amber",
  "white",
  "strobe",
  "strobe_mode",
  "color_temperature",
  "green_shift",
  "dim_to_warm",
  "dmx",
] as const;

export const blinderAmber = new Color("#ff9a20");
const limeColor = new Color("#a8ff35");
const whiteColor = new Color("#fff9e9");
const { clamp } = MathUtils;
const unit = (value: number) => clamp(value, 0, 1);

function word(data: ArrayValue["data"], offset: number) {
  return (byte(data[offset]) * 256 + byte(data[offset + 1])) / 65535;
}

function addEmitters(color: Color, lime: number, amber: number, white: number) {
  color.r += limeColor.r * lime + blinderAmber.r * amber + whiteColor.r * white;
  color.g += limeColor.g * lime + blinderAmber.g * amber + whiteColor.g * white;
  color.b += limeColor.b * lime + blinderAmber.b * amber + whiteColor.b * white;
}

// Approximate the blackbody white point in sRGB for the viewport.
function temperatureColor(color: Color, kelvin: number) {
  const t = clamp(kelvin, 1800, 8500) / 100;
  const red = t <= 66 ? 255 : 329.6987 * (t - 60) ** -0.1332;
  const green = t <= 66 ? 99.4708 * Math.log(t) - 161.1196 : 288.1222 * (t - 60) ** -0.0755;
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177 * Math.log(t - 10) - 305.0448;
  color.setRGB(byte(red) / 255, byte(green) / 255, byte(blue) / 255, SRGBColorSpace);
}

function applyStrobe(color: Color, time: number, speed: number, mode: number, seed: number) {
  const cycle = time * (1 + 19 * speed);
  const pulse = Math.floor(cycle);
  const phase = cycle - pulse;
  const randomDuty = ((Math.imul(pulse + 1, 1597334677) ^ Math.imul(seed + 1, 3812015801)) >>> 24) / 512;
  color.multiplyScalar(mode === 1 ? Math.sin(Math.PI * phase) : Number(phase < (mode === 2 ? randomDuty : 0.5)));
  return true;
}

export function readBlinderLight(
  color: Color,
  read: (signal: (typeof solIBlinderSignals)[number]) => ArrayValue | null,
  intensity: number,
  time: number,
  seed: number,
) {
  const dimmer = unit(scalar(read("dimmer")));
  const data = read("dmx")?.data;
  if (!dimmer && data?.length === 21) {
    const level = word(data, 0) * intensity;
    const shutter = Math.floor(byte(data[2]) / 32);
    if (level && shutter) {
      color.setRGB(word(data, 3), word(data, 5), word(data, 7));
      addEmitters(color, word(data, 9), word(data, 11), word(data, 13));
      color.multiplyScalar(level);
      if (shutter % 2 === 0) return applyStrobe(color, time, (byte(data[2]) % 32) / 31, shutter / 2 - 1, seed);
      return false;
    }
  }
  if (!dimmer || !intensity) {
    color.setRGB(0, 0, 0);
    return false;
  }

  const kelvin = scalar(read("color_temperature"));
  const warm = scalar(read("dim_to_warm")) >= 0.5;
  if (kelvin > 0 || warm) {
    const base = kelvin > 0 ? clamp(kelvin, 1800, 8500) : 3200;
    temperatureColor(color, warm ? MathUtils.lerp(1800, base, dimmer) : base);
  } else {
    signalColor(color, read("color"));
    addEmitters(color, unit(scalar(read("lime"))), unit(scalar(read("amber"))), unit(scalar(read("white"))));
  }
  const green = clamp(scalar(read("green_shift")), -1, 1);
  color.g *= 1 + green * 0.5;
  color.multiplyScalar(dimmer * intensity);
  const speed = unit(scalar(read("strobe")));
  return speed > 0 && applyStrobe(color, time, speed, Math.round(scalar(read("strobe_mode"))), seed);
}
