import { LIGHT_GRID_SIZE, LIGHT_TILE_SIZE, roomSurfaces } from "./room-surfaces.ts";

export const lightingVertex = `
out vec2 surfaceUv;
void main() {
  surfaceUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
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
uniform vec3 centers[${roomSurfaces.length}];
uniform vec3 axesU[${roomSurfaces.length}];
uniform vec3 axesV[${roomSurfaces.length}];
uniform vec3 normals[${roomSurfaces.length}];
void main() {
  vec2 grid = surfaceUv * ${LIGHT_GRID_SIZE}.0;
  ivec2 tile = ivec2(floor(grid));
  int surface = tile.x + tile.y * ${LIGHT_GRID_SIZE};
  vec2 uv = (fract(grid) * ${LIGHT_TILE_SIZE}.0 - 0.5) / ${LIGHT_TILE_SIZE - 1}.0 - 0.5;
  vec3 point = centers[surface] + uv.x * axesU[surface] + uv.y * axesV[surface];
  vec3 normal = normals[surface];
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
    total += energy * 3.333333 * cone * diffuse * cutoff / max(distanceSquared, 0.09);
  }
  irradiance = vec4(total, 1.0);
}`;
