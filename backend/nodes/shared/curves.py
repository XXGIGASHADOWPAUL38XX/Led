"""Normalized, piecewise curves with a bend per segment."""
import numpy as np


def validated_points(points):
    points = np.asarray(points, dtype=float)
    if (points.ndim != 2 or points.shape[1] != 2 or len(points) < 2 or not np.isfinite(points).all()
            or np.any((points < 0) | (points > 1)) or np.any(np.diff(points[:, 0]) <= 0)):
        raise ValueError('Provide ordered points in [0, 1] with distinct x coordinates')
    return points


def validated_slopes(slopes, count):
    slopes = np.zeros(count - 1) if slopes is None else np.asarray(slopes, dtype=float)
    if slopes.shape != (count - 1,) or not np.isfinite(slopes).all() or np.any(np.abs(slopes) > 1):
        raise ValueError('Provide one slope in [-1, 1] per segment')
    return slopes


def sample_curve(points, slopes, x):
    segment = np.clip(np.searchsorted(points[:, 0], x, side='right') - 1, 0, len(points) - 2)
    start, end = points[segment], points[segment + 1]
    t = np.clip((x - start[:, 0]) / (end[:, 0] - start[:, 0]), 0, 1)
    t -= slopes[segment] * t * (1 - t)
    return start[:, 1] + (end[:, 1] - start[:, 1]) * t
