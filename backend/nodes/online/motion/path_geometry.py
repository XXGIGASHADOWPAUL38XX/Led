"""Distance-parameterized 3D Bézier paths and room-space angles."""
import numpy as np


DEFAULT_PATHS = (
    ((-3, 5, 6), (-4, 4, 6), (-4, 2, 6), (-3, 1, 6)),
    ((3, 5, 6), (4, 4, 6), (4, 2, 6), (3, 1, 6)),
)
_STEPS = np.linspace(0, 1, 257)[:, None]
_INVERSE = 1 - _STEPS
_WEIGHTS = np.concatenate((_INVERSE ** 3, 3 * _INVERSE ** 2 * _STEPS, 3 * _INVERSE * _STEPS ** 2, _STEPS ** 3), axis=1)


class MotionPaths:
    def __init__(self, paths):
        points = np.asarray(paths, dtype=float)
        if points.shape != (2, 4, 3) or not np.isfinite(points).all():
            raise ValueError('Motion requires two Bézier paths with four finite 3D points each')
        self.samples = _WEIGHTS @ points
        distances = np.linalg.norm(np.diff(self.samples, axis=1), axis=2)
        self.distances = np.pad(np.cumsum(distances, axis=1), ((0, 0), (1, 0)))

    def targets(self, progress, fractions, offsets):
        edges = [
            np.array([np.interp(progress * distance[-1], distance, coordinate) for coordinate in path.T])
            for path, distance in zip(self.samples, self.distances)
        ]
        left, right = edges
        span = right - left
        targets = left[:, None] + span[:, None] * fractions
        length = np.linalg.norm(span)
        if length > 1e-8 and offsets.any():
            direction = span / length
            up = np.array([0., 1., 0.]) - direction * direction[1]
            if np.linalg.norm(up) < 1e-8:
                up = np.array([0., 0., 1.]) - direction * direction[2]
            targets += (up / np.linalg.norm(up))[:, None] * offsets
        return targets


def aim_angles(origins, targets):
    x, y, z = targets - origins
    return np.degrees(np.arctan2(x, z)), np.degrees(np.arctan2(-y, np.hypot(x, z)))
