import type { ShowRoom } from "@/api/sequencer";
import { BufferAttribute, Euler, MathUtils, PlaneGeometry, Quaternion, Vector3 } from "three";

export const LIGHT_TILE_SIZE = 96;
export const LIGHT_GRID_SIZE = 3;
export const LIGHT_ATLAS_SIZE = LIGHT_TILE_SIZE * LIGHT_GRID_SIZE;

type Vector = [number, number, number];
export type AuditoriumLayout = NonNullable<ShowRoom["auditorium"]>;
export type RoomSurface = {
  id: string;
  position: Vector;
  rotation: Vector;
  size: [number, number];
  u: Vector;
  v: Vector;
  normal: Vector;
  color: string;
  hidden?: boolean;
};

/** Geometry and lightmap parameterization share the same surface definitions. */
export const roomSurfaces: readonly RoomSurface[] = [
  {
    id: "floor",
    position: [0, 0, 0],
    rotation: [-Math.PI / 2, 0, 0],
    size: [24, 20],
    u: [24, 0, 0],
    v: [0, 0, -20],
    normal: [0, 1, 0],
    color: "#20232c",
  },
  {
    id: "back",
    position: [0, 4, -9.875],
    rotation: [0, 0, 0],
    size: [24, 8],
    u: [24, 0, 0],
    v: [0, 8, 0],
    normal: [0, 0, 1],
    color: "#22252f",
  },
  {
    id: "left",
    position: [-11.875, 4, 0],
    rotation: [0, Math.PI / 2, 0],
    size: [20, 8],
    u: [0, 0, -20],
    v: [0, 8, 0],
    normal: [1, 0, 0],
    color: "#191c24",
  },
  {
    id: "right",
    position: [11.875, 4, 0],
    rotation: [0, -Math.PI / 2, 0],
    size: [20, 8],
    u: [0, 0, 20],
    v: [0, 8, 0],
    normal: [-1, 0, 0],
    color: "#191c24",
  },
  {
    id: "stage-top",
    position: [0, 0.7, -7],
    rotation: [-Math.PI / 2, 0, 0],
    size: [12, 4],
    u: [12, 0, 0],
    v: [0, 0, -4],
    normal: [0, 1, 0],
    color: "#181b23",
  },
  {
    id: "stage-front",
    position: [0, 0.35, -5],
    rotation: [0, 0, 0],
    size: [12, 0.7],
    u: [12, 0, 0],
    v: [0, 0.7, 0],
    normal: [0, 0, 1],
    color: "#181b23",
  },
  {
    id: "stage-left",
    position: [-6, 0.35, -7],
    rotation: [0, -Math.PI / 2, 0],
    size: [4, 0.7],
    u: [0, 0, 4],
    v: [0, 0.7, 0],
    normal: [-1, 0, 0],
    color: "#181b23",
  },
  {
    id: "stage-right",
    position: [6, 0.35, -7],
    rotation: [0, Math.PI / 2, 0],
    size: [4, 0.7],
    u: [0, 0, -4],
    v: [0, 0.7, 0],
    normal: [1, 0, 0],
    color: "#181b23",
  },
  {
    id: "stage-back",
    position: [0, 0.35, -9],
    rotation: [0, Math.PI, 0],
    size: [12, 0.7],
    u: [-12, 0, 0],
    v: [0, 0.7, 0],
    normal: [0, 0, -1],
    color: "#181b23",
  },
];

export const openAirSurfaces: readonly RoomSurface[] = roomSurfaces.map((surface) =>
  surface.id === "floor"
    ? { ...surface, size: [120, 120], u: [120, 0, 0], v: [0, 0, -120] }
    : { ...surface, hidden: true, normal: [0, 0, 0] },
);

export function roomSurfaceLayout(stage?: {
  position: Vector;
  size: Vector;
  rotation: Vector;
}): readonly RoomSurface[] {
  if (!stage) return roomSurfaces;
  const orientation = new Quaternion().setFromEuler(new Euler(...(stage.rotation.map(MathUtils.degToRad) as Vector)));
  const center = new Vector3(...stage.position);
  const scale = new Vector3(stage.size[0] / 12, stage.size[1] / 0.7, stage.size[2] / 4);
  return roomSurfaces.map((surface) => {
    if (!surface.id.startsWith("stage-")) return surface;
    const u = new Vector3(...surface.u).multiply(scale).applyQuaternion(orientation);
    const v = new Vector3(...surface.v).multiply(scale).applyQuaternion(orientation);
    const world = new Vector3(...surface.position)
      .sub(new Vector3(0, 0.35, -7))
      .multiply(scale)
      .applyQuaternion(orientation)
      .add(center);
    const rotation = new Euler().setFromQuaternion(
      orientation.clone().multiply(new Quaternion().setFromEuler(new Euler(...surface.rotation))),
    );
    return {
      ...surface,
      position: [world.x, world.y, world.z],
      rotation: [rotation.x, rotation.y, rotation.z],
      size: [u.length(), v.length()],
      u: [u.x, u.y, u.z],
      v: [v.x, v.y, v.z],
      normal: new Vector3(...surface.normal).applyQuaternion(orientation).toArray(),
    };
  });
}

export const auditoriumSurfaceCount = roomSurfaces.length + 2;
export const lightGridSize = (count: number) => Math.max(LIGHT_GRID_SIZE, Math.ceil(Math.sqrt(count)));

export function auditoriumSurfaces(layout: AuditoriumLayout, surfaces: readonly RoomSurface[]): readonly RoomSurface[] {
  const { width, depth, height } = layout;
  const floor = { ...surfaces[0], size: [width, depth] as [number, number], u: [width, 0, 0] as Vector,
    v: [0, 0, -depth] as Vector };
  const walls: RoomSurface[] = [
    { ...surfaces[1], position: [0, height / 2, -depth / 2], size: [width, height], u: [width, 0, 0], v: [0, height, 0] },
    { ...surfaces[2], position: [-width / 2, height / 2, 0], size: [depth, height], u: [0, 0, -depth], v: [0, height, 0] },
    { ...surfaces[3], position: [width / 2, height / 2, 0], size: [depth, height], u: [0, 0, depth], v: [0, height, 0] },
  ];
  const rear: RoomSurface = { ...walls[0], id: "rear", position: [0, height / 2, depth / 2],
    rotation: [0, Math.PI, 0], u: [-width, 0, 0], normal: [0, 0, -1] };
  const ceiling: RoomSurface = { ...floor, id: "ceiling", position: [0, height, 0],
    rotation: [Math.PI / 2, 0, 0], v: [0, 0, depth], normal: [0, -1, 0], color: "#22242a" };
  return [floor, ...walls, ...surfaces.slice(4), rear, ceiling];
}

export function surfaceGeometry(surface: RoomSurface, index: number, gridSize = LIGHT_GRID_SIZE) {
  const atlasSize = gridSize * LIGHT_TILE_SIZE;
  const geometry = new PlaneGeometry(...surface.size);
  const uv = geometry.getAttribute("uv");
  const atlas = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    atlas[i * 2] =
      ((index % gridSize) * LIGHT_TILE_SIZE + 0.5 + uv.getX(i) * (LIGHT_TILE_SIZE - 1)) / atlasSize;
    atlas[i * 2 + 1] =
      (Math.floor(index / gridSize) * LIGHT_TILE_SIZE + 0.5 + uv.getY(i) * (LIGHT_TILE_SIZE - 1)) /
      atlasSize;
  }
  geometry.setAttribute("uv1", new BufferAttribute(atlas, 2));
  return geometry;
}
