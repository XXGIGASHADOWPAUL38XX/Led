import { Color, Vector3 } from "three";
import { referenceIntensity, type beamOptics } from "./beam-optics.ts";
import { roomSurfaces, type RoomSurface } from "./room-surfaces.ts";

export const roomLightRange = 35;
export const laserLightRange = 100;

/** Intersect the beam's axis with the same surfaces sampled by the light atlas. */
export function beamRange(
  origin: Vector3,
  direction: Vector3,
  offset: Vector3,
  surfaces: readonly RoomSurface[] = roomSurfaces,
  limit = roomLightRange,
) {
  let range = limit;
  for (const {
    position,
    u,
    v,
    normal: [nx, ny, nz],
    size,
  } of surfaces) {
    const facing = direction.x * nx + direction.y * ny + direction.z * nz;
    if (facing >= -0.0001) continue;
    const [dx, dy, dz] = position;
    const distance = ((dx - origin.x) * nx + (dy - origin.y) * ny + (dz - origin.z) * nz) / facing;
    if (distance <= 0.01 || distance >= range) continue;
    offset.copy(direction).multiplyScalar(distance).add(origin);
    offset.set(offset.x - dx, offset.y - dy, offset.z - dz);
    const along = ([x, y, z]: readonly number[]) => offset.x * x + offset.y * y + offset.z * z;
    if (Math.abs(along(u)) <= size[0] ** 2 / 2 && Math.abs(along(v)) <= size[1] ** 2 / 2) range = distance;
  }
  return range;
}

/** Packed as four RGBA texels for one beam in the shared surface-lighting pass. */
export class BeamLighting {
  readonly origin = new Vector3();
  readonly direction = new Vector3();
  readonly energy = new Color(0, 0, 0);
  range = 0;
  outer = 0;
  inner = 0;
  revision = 0;
  gobo = 0;
  intensity = referenceIntensity;
  extinction = 0;

  set(origin: Vector3, direction: Vector3, energy: Color, range: number, width: number, softness: number) {
    this.setProfile(origin, direction, energy, range, {
      outer: Math.cos(width),
      inner: Math.cos(width * softness),
      intensity: referenceIntensity,
    });
  }

  setProfile(
    origin: Vector3,
    direction: Vector3,
    energy: Color,
    range: number,
    { outer, inner, intensity }: Omit<ReturnType<typeof beamOptics>, "slope">,
    extinction = 0,
    gobo = 0,
  ) {
    if (
      this.origin.equals(origin) &&
      this.direction.equals(direction) &&
      this.energy.equals(energy) &&
      range === this.range &&
      outer === this.outer &&
      inner === this.inner &&
      gobo === this.gobo &&
      intensity === this.intensity &&
      extinction === this.extinction
    )
      return;
    this.origin.copy(origin);
    this.direction.copy(direction);
    this.energy.copy(energy);
    this.range = range;
    this.outer = outer;
    this.inner = inner;
    this.gobo = gobo;
    this.intensity = intensity;
    this.extinction = extinction;
    this.revision++;
  }
}
