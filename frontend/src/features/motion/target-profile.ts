import { curveY, sampleCurve, type CurvePoint, type CurveValue } from "@/lib/curves/curve";

export type TargetProfile = Pick<CurveValue, "points" | "slopes"> & {
  kind: "line" | "curved" | "saw" | "square" | "random" | "custom";
  height: number;
  count: number;
  bend: number;
  seed: number;
};
export type MotionEnd = "start" | "end";
export type MotionProfiles = Record<MotionEnd, TargetProfile>;

const start: CurvePoint = [0, 0.5];
const end: CurvePoint = [1, 0.5];

const lineProfile: TargetProfile = {
  kind: "line",
  height: 2,
  count: 3,
  bend: 0.6,
  seed: 0,
  points: [start, end],
  slopes: [0],
};
export const lineProfiles: MotionProfiles = { start: lineProfile, end: lineProfile };

export function makeTargetProfile(profile: TargetProfile): TargetProfile {
  const { kind, count, bend } = profile;
  if (kind === "custom") return profile;
  const points: CurvePoint[] = [start];
  let seed = profile.seed;
  for (let i = 0; i < count; i++) {
    switch (kind) {
      case "curved":
        points.push([(i + 0.5) / count, 1]);
        if (i + 1 < count) points.push([(i + 1) / count, 0.5]);
        break;
      case "saw":
        points.push([(i + 0.08) / count, 0], [(i + 0.95) / count, 1]);
        break;
      case "square": {
        const level = i % 2 === 0 ? 1 : 0;
        points.push([(i + 0.06) / count, level], [(i + 0.94) / count, level]);
        break;
      }
      case "random": {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        points.push([(i + 1) / (count * 2 + 1), seed / 2 ** 32]);
        break;
      }
    }
  }
  if (kind === "random")
    points.push(
      ...points
        .slice(1)
        .reverse()
        .map(([x, y]): CurvePoint => [1 - x, y]),
    );
  points.push(end);
  const slopes = points.slice(1).map((_, i) => (kind === "curved" ? (i % 2 === 0 ? bend : -bend) : 0));
  return { ...profile, points, slopes };
}

export function profileOffset(profile: TargetProfile, fraction: number) {
  return profile.kind === "line" ? 0 : (sampleCurve(profile, fraction) * 2 - 1) * profile.height;
}

function profilePolyline({ points, slopes, height, kind }: TargetProfile): CurvePoint[] {
  if (kind === "line")
    return [
      [0, 0],
      [1, 0],
    ];
  return [
    ...points.slice(0, -1).flatMap((point, index) => {
      const next = points[index + 1];
      return Array.from({ length: 8 }, (_, sample): CurvePoint => {
        const t = sample / 8;
        return [point[0] + (next[0] - point[0]) * t, (curveY(point, next, slopes[index], t) * 2 - 1) * height];
      });
    }),
    [1, 0],
  ];
}

export function sampleTargetProfile(profile: TargetProfile, count: number) {
  const targets = Array.from({ length: count }, (_, index): CurvePoint => {
    const fraction = count === 1 ? 0.5 : index / (count - 1);
    return [fraction, profileOffset(profile, fraction)];
  });
  return { targets, outline: profilePolyline(profile) };
}
