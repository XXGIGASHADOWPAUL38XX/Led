import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, ShaderMaterial } from "three";
import { beamAperture, beamOpticsShader } from "./beam-optics";

// Camera preview exposure for light scattered toward the viewer.
const hazeExposure = 3;

export function beamHazeGeometry() {
  return new CylinderGeometry(1, 1, 1, 24).rotateX(Math.PI / 2).translate(0, 0, 0.5);
}

export const hazeVertex = `
uniform float aperture;
varying vec3 worldPoint;
varying vec3 beamOrigin;
varying vec3 beamAxis;
varying float beamLength;
varying float beamSlope;
void main() {
  beamOrigin = modelMatrix[3].xyz;
  beamLength = length(modelMatrix[2].xyz);
  beamAxis = modelMatrix[2].xyz / beamLength;
  float endRadius = length(modelMatrix[0].xyz);
  beamSlope = (endRadius - aperture) / beamLength;
  vec3 point = vec3(position.xy * mix(aperture / endRadius, 1.0, position.z), position.z);
  worldPoint = (modelMatrix * vec4(point, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.0);
}`;

export const hazeFragment = `
uniform vec3 energy;
uniform float hazeDensity;
uniform float aperture;
uniform float outer;
uniform float gobo;
varying vec3 worldPoint;
varying vec3 beamOrigin;
varying vec3 beamAxis;
varying float beamLength;
varying float beamSlope;
${beamOpticsShader}

void main() {
  vec3 view = worldPoint - cameraPosition;
  float surfaceDistance = length(view);
  vec3 ray = view / max(surfaceDistance, 0.0001);
  vec3 origin = cameraPosition - beamOrigin;
  float z0 = dot(origin, beamAxis);
  float dz = dot(ray, beamAxis);
  vec3 radial = origin - z0 * beamAxis;
  vec3 radialStep = ray - dz * beamAxis;
  float r0 = aperture + z0 * beamSlope;
  bool cameraInside = z0 >= 0.0 && z0 <= beamLength && dot(radial, radial) < r0 * r0;
  if (gl_FrontFacing == cameraInside) discard;
  float near = cameraInside ? 0.0 : max(0.0, surfaceDistance - 0.0001);
  float far = cameraInside ? surfaceDistance : surfaceDistance + 2.0 * beamLength;

  // Clip the view ray at the two ends of the beam, then at its tapered sides.
  if (abs(dz) > 0.0001) {
    vec2 ends = (vec2(0.0, beamLength) - z0) / dz;
    near = max(near, min(ends.x, ends.y));
    far = min(far, max(ends.x, ends.y));
  }
  float dr = dz * beamSlope;
  float a = dot(radialStep, radialStep) - dr * dr;
  float b = dot(radial, radialStep) - r0 * dr;
  float c = dot(radial, radial) - r0 * r0;
  float discriminant = b * b - a * c;

  if (abs(a) < 0.00001) {
    if (abs(b) > 0.00001) {
      float hit = -c / (2.0 * b);
      if (b > 0.0) far = min(far, hit);
      else near = max(near, hit);
    } else if (c > 0.0) {
      discard;
    }
  } else if (discriminant > 0.0) {
    vec2 hits = (-b + vec2(-1.0, 1.0) * sqrt(discriminant)) / a;
    float enter = min(hits.x, hits.y);
    float exit = max(hits.x, hits.y);
    if (a > 0.0) {
      near = max(near, enter);
      far = min(far, exit);
    } else if (far > exit) {
      near = max(near, exit);
    } else {
      far = min(far, enter);
    }
  } else if (a > 0.0) {
    discard;
  }

  float span = far - near;
  if (span <= 0.0) discard;
  float stepSize = span / 3.0;
  float scatteredFraction = 1.0 - exp(-hazeDensity * stepSize);
  float scattering = 0.0;
  for (int i = 0; i < 3; ++i) {
    float t = near + stepSize * (float(i) + 0.5);
    vec3 delta = origin + t * ray;
    float distanceSquared = dot(delta, delta);
    float cone = beamFalloff(delta, beamAxis, outer, 1.0, gobo);
    // Beer–Lambert attenuation along both segments of the single-scattering path.
    float transmittance = exp(-hazeDensity * (sqrt(distanceSquared) + t - stepSize * 0.5));
    scattering += cone * transmittance / max(distanceSquared, aperture * aperture);
  }
  // Normalized Henyey–Greenstein phase function for forward-scattering haze.
  float g = 0.45;
  float phase = (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g + 2.0 * g * dot(beamAxis, ray), 1.5));
  gl_FragColor = vec4(energy * (${hazeExposure.toFixed(1)} * scatteredFraction * scattering * phase), 1.0);
}`;

export class BeamHaze extends ShaderMaterial {
  constructor() {
    super({
      uniforms: {
        energy: { value: new Color() },
        hazeDensity: { value: 0 },
        aperture: { value: beamAperture },
        outer: { value: 0 },
        gobo: { value: 0 },
      },
      vertexShader: hazeVertex,
      fragmentShader: "#include <common>\n" + hazeFragment,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
      blending: AdditiveBlending,
    });
  }

  update(color: Color, intensity: number, density: number, outer: number, gobo: number) {
    this.uniforms.energy.value.copy(color).multiplyScalar(intensity);
    this.uniforms.hazeDensity.value = density;
    this.uniforms.outer.value = outer;
    this.uniforms.gobo.value = gobo;
    this.uniformsNeedUpdate = true;
  }
}
