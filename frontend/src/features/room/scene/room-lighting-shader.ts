import { LIGHT_TILE_SIZE, auditoriumSurfaceCount, roomSurfaces } from "./room-surfaces.ts";
import { beamAperture, beamOpticsShader } from "./beam-optics.ts";

const firstStageSurface = roomSurfaces.findIndex(({ id }) => id.startsWith("stage-"));
const nominalLedIntensity = 5;

export const lightingVertex = `
out vec2 surfaceUv;
void main() {
  surfaceUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const combineLightingFragment = `
precision highp float;
in vec2 surfaceUv;
out vec4 irradiance;
uniform sampler2D bandLighting;
uniform sampler2D beamLighting;
void main() {
  vec3 bands = texture(bandLighting, surfaceUv).rgb;
  vec3 beams = texture(beamLighting, surfaceUv).rgb;
  irradiance = vec4(bands + beams, 1.0);
}`;

export const lightingFragment = `
precision highp float;
precision highp int;
in vec2 surfaceUv;
out vec4 irradiance;
uniform sampler2D leds;
uniform int ledCount;
uniform float bandLength;
uniform mat4 bandMatrix;
uniform bool beamPass;
uniform sampler2D beams;
uniform int beamCount;
uniform int gridSize;
uniform int surfaceCount;
uniform vec3 centers[${auditoriumSurfaceCount}];
uniform vec3 axesU[${auditoriumSurfaceCount}];
uniform vec3 axesV[${auditoriumSurfaceCount}];
uniform vec3 normals[${auditoriumSurfaceCount}];
${beamOpticsShader}

bool stageBlocks(vec3 origin, vec3 direction, float distance, int receiver) {
  for (int i = ${firstStageSurface}; i < ${roomSurfaces.length}; ++i) {
    if (i == receiver) continue;
    float facing = dot(direction, normals[i]);
    if (facing >= -0.0001) continue;
    float hit = dot(centers[i] - origin, normals[i]) / facing;
    if (hit <= 0.001 || hit >= distance - 0.001) continue;
    vec3 offset = origin + hit * direction - centers[i];
    if (abs(dot(offset, axesU[i])) <= 0.5 * dot(axesU[i], axesU[i]) &&
        abs(dot(offset, axesV[i])) <= 0.5 * dot(axesV[i], axesV[i])) return true;
  }
  return false;
}

void main() {
  vec2 grid = surfaceUv * float(gridSize);
  ivec2 tile = ivec2(floor(grid));
  int surface = tile.x + tile.y * gridSize;
  if (surface >= surfaceCount) { irradiance = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 uv = (fract(grid) * ${LIGHT_TILE_SIZE}.0 - 0.5) / ${LIGHT_TILE_SIZE - 1}.0 - 0.5;
  vec3 point = centers[surface] + uv.x * axesU[surface] + uv.y * axesV[surface];
  vec3 normal = normals[surface];
  if (beamPass) {
    vec3 total = vec3(0.0);
    for (int i = 0; i < beamCount; i++) {
      vec4 source = texelFetch(beams, ivec2(0, i), 0);
      vec4 aim = texelFetch(beams, ivec2(1, i), 0);
      vec3 delta = point - source.xyz;
      float depth = dot(delta, aim.xyz);
      if (depth <= 0.0 || depth > source.w) continue;
      float distanceSquared = dot(delta, delta);
      float distance = sqrt(distanceSquared);
      if (depth <= aim.w * distance) continue;
      vec3 direction = delta / distance;
      float diffuse = dot(normal, -direction);
      if (diffuse <= 0.0) continue;
      vec4 light = texelFetch(beams, ivec2(2, i), 0);
      vec3 optics = texelFetch(beams, ivec2(3, i), 0).xyz;
      float cone = beamFalloff(delta, aim.xyz, aim.w, light.w, optics.x);
      if (cone <= 0.0 || stageBlocks(source.xyz, direction, distance, surface)) continue;
      float transmittance = exp(-optics.z * distance);
      total += light.rgb * optics.y * cone * diffuse * transmittance / max(distanceSquared, ${beamAperture ** 2});
    }
    irradiance = vec4(total, 1.0);
    return;
  }
  vec3 forward = normalize((bandMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  vec3 origin = (bandMatrix * vec4(0.0, 0.0, 0.15, 1.0)).xyz;
  // Every LED shares an emission plane; surfaces behind it receive no direct spill.
  if (dot(point - origin, forward) <= 0.0) { irradiance = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 total = vec3(0.0);
  // Dynamic texture fetches keep shader size and uniform usage independent of LED count.
  for (int i = 0; i < ledCount; i++) {
    vec3 energy = texelFetch(leds, ivec2(i, 0), 0).rgb;
    if (max(max(energy.r, energy.g), energy.b) <= 0.0) continue;
    float x = ledCount == 1 ? 0.0 : (float(i) / float(ledCount - 1) - 0.5) * bandLength;
    vec3 source = (bandMatrix * vec4(x, 0.0, 0.15, 1.0)).xyz;
    vec3 delta = point - source;
    float distanceSquared = dot(delta, delta);
    if (distanceSquared >= 324.0) continue;
    vec3 direction = delta * inversesqrt(max(distanceSquared, 0.0001));
    float cone = smoothstep(0.5, 0.913545, dot(direction, forward));
    float diffuse = max(dot(normal, -direction), 0.0);
    float cutoff = pow(max(1.0 - pow(distanceSquared / 324.0, 2.0), 0.0), 2.0);
    // Nominal per-LED intensity, inverse-square falloff, and a soft near-field bound.
    total += energy * ${nominalLedIntensity.toFixed(1)} * cone * diffuse * cutoff / max(distanceSquared, 0.09);
  }
  irradiance = vec4(total, 1.0);
}`;
