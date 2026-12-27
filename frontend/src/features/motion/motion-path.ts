import { CubicBezierCurve3, Vector3 } from "three";
import type { SpatialPoint } from "@/components/spatial/spatial-editor";
import type { MotionEnd, sampleTargetProfile } from "./target-profile";

type CubicPath = [SpatialPoint, SpatialPoint, SpatialPoint, SpatialPoint];
export type MotionPaths = [CubicPath, CubicPath];

export function makeBezier([a, b, c, d]: CubicPath): CubicBezierCurve3 {
  const curve = new CubicBezierCurve3(new Vector3(...a), new Vector3(...b), new Vector3(...c), new Vector3(...d));
  curve.arcLengthDivisions = 256;
  return curve;
}

function projectSpan(curves: readonly CubicBezierCurve3[], progress: number) {
  const [left, right] = curves.map((curve) => (curve.getLength() === 0 ? curve.v0 : curve.getPointAt(progress)));
  const axis = right.clone().sub(left);
  const up = new Vector3();
  if (axis.length() > 1e-8) {
    axis.normalize();
    up.set(0, 1, 0).addScaledVector(axis, -axis.y);
    if (up.length() < 1e-8) up.set(0, 0, 1).addScaledVector(axis, -axis.z);
    up.normalize();
  }
  return ([fraction, offset]: readonly [number, number]) =>
    left.clone().lerp(right, fraction).addScaledVector(up, offset).toArray();
}

type ProfileSamples = Record<MotionEnd, ReturnType<typeof sampleTargetProfile>>;

export function motionPreviewTargets(curves: readonly CubicBezierCurve3[], progress: number, samples: ProfileSamples) {
  const project = projectSpan(curves, progress);
  return samples.start.targets.map(([fraction, start], index) =>
    project([fraction, start + (samples.end.targets[index][1] - start) * progress]),
  );
}

export function motionProfileOutlines(curves: readonly CubicBezierCurve3[], samples: ProfileSamples) {
  return {
    start: samples.start.outline.map(projectSpan(curves, 0)),
    end: samples.end.outline.map(projectSpan(curves, 1)),
  };
}
