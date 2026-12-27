import { MathUtils } from "three";
import type { OpticalFixture } from "../elements/main/fixture-elements";

// Robe MMX Spot open-beam readings at 10 m, converted from lux to candela.
const mmxNarrow = { angle: 9.8, candela: 26_325 * 100 };
const mmxWide = { angle: 46.5, candela: 2_054 * 100 };
// Claypaky Sharpy is a measured reference for the venue's unspecified Beam 200 model.
const beam200Candela = 59_760 * 20 ** 2;
const solidAngle = (angle: number) => 2 * Math.PI * (1 - Math.cos(MathUtils.degToRad(angle / 2)));
const mmxExponent =
  Math.log(mmxWide.candela / mmxNarrow.candela) / Math.log(solidAngle(mmxWide.angle) / solidAngle(mmxNarrow.angle));

const mmxIntensity = (angle: number) =>
  mmxNarrow.candela * (solidAngle(angle) / solidAngle(mmxNarrow.angle)) ** mmxExponent;

// The preview uses scene units. Retain the original exposure at the preset's former 16° zoom.
export const referenceIntensity = 120;
const previewCandela = mmxIntensity(16) / referenceIntensity;
// Reference RGB laser output, converted to approximate photopic lumens.
const laserLuminousFlux = 30 * 220;
const laserIntensity = (width: number) => laserLuminousFlux / (solidAngle(width) * previewCandela);

const peakIntensity = {
  moving_head_beam: () => beam200Candela / previewCandela,
  moving_head_spot: (width: number) =>
    mmxIntensity(MathUtils.clamp(width, mmxNarrow.angle, mmxWide.angle)) / previewCandela,
  moving_head_wash: () => referenceIntensity,
  laser_projector: laserIntensity,
  lightwave_prism_60w: () => referenceIntensity,
} satisfies Record<OpticalFixture["kind"], (width: number) => number>;

export const beamAperture = 0.12;

export function beamOptics(width: number, kind: OpticalFixture["kind"]) {
  // Cosine-space smoothstep reaches half intensity at the specified beam width.
  const outer = 2 * Math.cos(MathUtils.degToRad(width / 2)) - 1;
  return {
    outer,
    inner: 1,
    slope: Math.sqrt(1 - outer * outer) / outer,
    intensity: peakIntensity[kind](width),
  };
}

export const beamOpticsShader = `
float beamFalloff(vec3 delta, vec3 axis, float outer, float inner, float gobo) {
  float depth = dot(delta, axis);
  float cone = smoothstep(outer, inner, depth * inversesqrt(dot(delta, delta)));
  if (gobo <= 0.0 || cone <= 0.0) return cone;

  vec3 up = abs(axis.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 right = normalize(cross(axis, up));
  float radius = max(0.001, depth * sqrt(1.0 - outer * outer) / outer);
  vec2 pattern = vec2(dot(delta, right), dot(delta, cross(right, axis))) / radius;
  if (gobo < 1.5) {
    return cone * (1.0 - smoothstep(0.17, 0.38, length(fract(pattern * 1.35 + 0.5) - 0.5)));
  }
  return cone * smoothstep(0.25, 0.65, abs(sin(pattern.x * 11.0)));
}
`;
