"""Fit onset intervals and carry their group identities across rolling fits."""
import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import squareform


def unit_rows(values):
    norm = np.linalg.norm(values, axis=-1, keepdims=True)
    return np.divide(values, norm, out=np.zeros_like(values), where=norm > 0)


def pitch_profiles(values):
    total = values.sum(axis=-1, keepdims=True)
    return np.divide(values, total, out=np.zeros_like(values), where=total > 0)


def pitch_similarity(a, b):
    overlap = np.minimum(a, b).sum(axis=-1)
    total = np.maximum(a, b).sum(axis=-1)
    return np.divide(overlap, total, out=np.zeros_like(overlap), where=total > 0)


def fit_intervals(intervals, mode, cutoff):
    frames = np.concatenate([data for _, data in intervals])
    lengths = [len(data) for _, data in intervals]
    edges = np.r_[0, np.cumsum(lengths)]
    owners = np.repeat(np.arange(len(lengths)), lengths)
    active = frames[:, 0] > 0
    values = frames[:, 1:]
    if mode == 'notes':
        active &= values.any(axis=1)
    profiles = np.add.reduceat(values, edges[:-1], axis=0) / np.asarray(lengths)[:, None]
    audible = np.logical_or.reduceat(active, edges[:-1])
    labels = np.zeros(len(lengths), dtype=int)
    points = np.zeros((len(lengths), 2))
    scores = np.zeros(len(frames))
    pitches = np.full(len(frames), -1)
    if not audible.any():
        return labels, points, profiles, scores, pitches

    reference = profiles[audible]
    if mode == 'notes':
        vectors = pitch_profiles(reference)
        similarity = pitch_similarity(vectors[:, None], vectors)
        note_frames = pitch_profiles(values)
        scores = pitch_similarity(note_frames, pitch_profiles(profiles)[owners])
        active &= note_frames.any(axis=1)
        pitches = values.argmax(axis=1)
    else:
        center = reference.mean(axis=0)
        spread = reference.std(axis=0)
        scale = np.where(spread > np.finfo(np.float32).eps, spread, np.inf)
        vectors = unit_rows((reference - center) / scale)
        similarity = np.clip(vectors @ vectors.T, 0, 1)
        flat = ~vectors.any(axis=1)
        similarity[np.ix_(flat, flat)] = 1
        local = unit_rows((values - center) / scale)
        template = unit_rows((profiles - center) / scale)[owners]
        scores = np.clip(np.einsum('ij,ij->i', local, template), 0, 1)
        scores[~local.any(axis=1) & ~template.any(axis=1)] = 1
        centered = reference - center
        _, _, axes = np.linalg.svd(centered, full_matrices=False)
        points[audible, :min(2, len(axes))] = centered @ axes[:2].T
    if len(reference) > 1:
        tree = linkage(squareform(1 - similarity, checks=False), method='average')
        labels[audible] = fcluster(tree, 1 - cutoff, criterion='distance')
    else:
        labels[audible] = 1

    scores[~active] = -1
    return labels, points, profiles, scores, pitches


def stable_groups(labels, starts, profiles, previous, next_id, cutoff, mode):
    groups = np.unique(labels[labels > 0])
    members = [set(starts[labels == group]) for group in groups]
    centroids = [profiles[labels == group].mean(axis=0) for group in groups]
    ids = np.zeros(len(groups), dtype=int)
    if len(groups) and previous:
        old_ids = list(previous)
        overlap = np.asarray([[len(current & previous[id_][0]) for id_ in old_ids] for current in members])
        old = np.stack([previous[id_][1] for id_ in old_ids])
        new = np.stack(centroids)
        if mode == 'notes':
            similarity = pitch_similarity(pitch_profiles(new)[:, None], pitch_profiles(old))
        else:
            reference = np.concatenate((new, old))
            spread = reference.std(axis=0)
            scale = np.where(spread > np.finfo(np.float32).eps, spread, np.inf)
            similarity = np.clip(unit_rows(new / scale) @ unit_rows(old / scale).T, 0, 1)
            similarity[(new[:, None] == old).all(axis=-1)] = 1
        valid = (overlap > 0) | (similarity >= cutoff)
        weights = np.where(valid, overlap * (len(groups) + 1) + similarity + 1e-6, 0)
        rows, cols = linear_sum_assignment(weights, maximize=True)
        for row, col in zip(rows, cols):
            if valid[row, col]:
                ids[row] = old_ids[col]
    fresh = ids == 0
    ids[fresh] = np.arange(next_id, next_id + np.count_nonzero(fresh))
    stable = np.zeros_like(labels)
    for group, id_ in zip(groups, ids):
        stable[labels == group] = id_
    return stable, dict(zip(ids, zip(members, centroids))), next_id + np.count_nonzero(fresh)


class OnlineProfiles:
    """Assign subsequent intervals against the seed scale without relabeling older frames."""

    def __init__(self, mode, profiles, groups, next_id, limit):
        self.mode = mode
        self.ids = list(groups)
        self.centroids = [centroid.copy() for _, centroid in groups.values()]
        self.next_id = next_id
        self.limit = limit
        self.center = profiles.mean(axis=0)
        spread = profiles.std(axis=0)
        self.scale = np.where(spread > np.finfo(np.float32).eps, spread, np.inf)
        _, _, basis = np.linalg.svd(profiles - self.center, full_matrices=False)
        self.axes = basis[:2].T

    def _similarity(self, a, b):
        if self.mode == 'notes':
            return pitch_similarity(pitch_profiles(a), pitch_profiles(b))
        left = unit_rows((a - self.center) / self.scale)
        right = unit_rows((b - self.center) / self.scale)
        scores = np.clip((left * right).sum(axis=-1), 0, 1)
        return np.where(~left.any(axis=-1) & ~right.any(axis=-1), 1, scores)

    def assign(self, frames, cutoff):
        values = frames[:, 1:]
        active = frames[:, 0] > 0
        if self.mode == 'notes':
            active &= values.any(axis=1)
        if not active.any():
            return 0, None, None, None

        profile = values.mean(axis=0)
        best = None
        if self.centroids:
            similarities = self._similarity(profile[None, :], np.stack(self.centroids))
            index = int(np.argmax(similarities))
            if similarities[index] >= cutoff:
                best = index

        if best is None:
            if len(self.ids) >= self.limit:
                return 0, None, None, None
            self.ids.append(self.next_id)
            self.centroids.append(profile)
            id_ = self.next_id
            self.next_id += 1
            point = (profile - self.center) @ self.axes
        else:
            id_ = self.ids[best]
            self.centroids[best] += 0.1 * (profile - self.centroids[best])
            point = None

        scores = self._similarity(values, profile[None, :])
        scores[~active] = -1
        pitches = values.argmax(axis=1) if self.mode == 'notes' else np.full(len(values), -1)
        return id_, scores, pitches, point
