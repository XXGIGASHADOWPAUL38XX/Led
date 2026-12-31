"""Fixed-length features and clustering for spectrogram curves."""
from itertools import combinations

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage

from tmp.stems_detect.settings import GroupSettings


def curve_features(curves, frequencies, frame_step):
    """Measure pitch change, line angle, and absolute endpoint pitches."""
    ends = np.stack([curve[[0, -1]] for curve in curves])
    ends = np.where(ends[:, :1, :1] > ends[:, -1:, :1], ends[:, ::-1], ends)
    time = ends[:, :, 0] * frame_step / .1
    pitch = np.interp(ends[:, :, 1], np.arange(len(frequencies)), np.log2(frequencies))
    dx = time[:, 1] - time[:, 0]
    dy = pitch[:, 1] - pitch[:, 0]
    points = np.column_stack((dy, np.degrees(np.arctan2(dy, dx)), pitch))
    span = np.ptp(points, axis=0)
    return np.divide(points - points.min(axis=0), span, out=np.zeros_like(points), where=span > 0)


def cluster_curves(curves, frequencies, frame_step, settings=GroupSettings()):
    if len(curves) < settings.min_cluster_size:
        return np.full(len(curves), -1, dtype=int)
    points = curve_features(curves, frequencies, frame_step)
    tree = linkage(points, method='complete', metric='chebyshev')
    labels = fcluster(tree, settings.feature_tolerance, criterion='distance')
    keeps = np.bincount(labels) >= settings.min_cluster_size
    group_ids = np.full(len(keeps), -1, dtype=int)
    group_ids[keeps] = np.arange(keeps.sum())
    return group_ids[labels]


def occurrence_intervals(bounds):
    intervals = []
    for start, end in sorted(bounds, key=lambda span: span[0]):
        if intervals and start < intervals[-1][1]:
            intervals[-1][1] = max(intervals[-1][1], end)
        else:
            intervals.append([start, end])
    return intervals


def overlap_count(left, right):
    i = j = matches = 0
    while i < len(left) and j < len(right):
        start_a, end_a = left[i]
        start_b, end_b = right[j]
        if end_a <= start_b:
            i += 1
        elif end_b <= start_a:
            j += 1
        else:
            matches += 1
            i += 1
            j += 1
    return matches


def merge_cooccurring_groups(curves, labels, min_overlap, min_matches=3):
    """Merge groups that repeatedly overlap in both directions."""
    assigned = labels >= 0
    groups, indices = np.unique(labels[assigned], return_inverse=True)
    if len(groups) < 2:
        return labels

    times = np.stack([curve[[0, -1], 0] for curve in curves])[assigned]
    bounds = np.column_stack((times.min(axis=1) - .5, times.max(axis=1) + .5))
    occurrences = [occurrence_intervals(bounds[indices == index]) for index in range(len(groups))]
    distances = []
    for left, right in combinations(occurrences, 2):
        matches = overlap_count(left, right)
        similarity = matches / max(len(left), len(right)) if matches >= min_matches else 0
        distances.append(1 - similarity)

    tree = linkage(np.asarray(distances), method='complete')
    merged = fcluster(tree, 1 - min_overlap, criterion='distance')
    result = labels.copy()
    result[assigned] = merged[indices] - 1
    return result
