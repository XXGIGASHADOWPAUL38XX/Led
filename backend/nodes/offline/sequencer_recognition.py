"""Find repeated spectral patterns and subtract their contribution from the track."""
from dataclasses import dataclass

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from scipy.signal import find_peaks
from scipy.spatial import cKDTree

from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


WINDOWS = (5, 15, 35)
MIN_REPEATS = 3
SEED_LIMIT = 1536
NEIGHBORS = 24
CANDIDATES = 3
MATCH_BATCH = 512
COMMON_PERCENTILE = 20
MIN_EXPLAINED = 0.001
MATCH_PROMINENCE = 0.075


@dataclass(frozen=True)
class Pattern:
    starts: np.ndarray
    removed: np.ndarray

    @property
    def energy(self):
        return float(self.removed.sum(dtype=np.float64))


def candidate_starts(residual, length, energy, minimum_energy):
    """Shortlist recurring shapes from across the song with compact time-band summaries."""
    eligible = np.flatnonzero(energy >= minimum_energy)
    if len(eligible) < MIN_REPEATS:
        return []
    seeds = eligible[np.linspace(0, len(eligible) - 1, min(len(eligible), SEED_LIMIT), dtype=np.intp)]
    edges = np.linspace(0, length, 4, dtype=np.intp)
    prefix = np.pad(np.cumsum(residual, axis=0, dtype=np.float64), ((1, 0), (0, 0)))
    bins = prefix[seeds[:, None] + edges[1:]] - prefix[seeds[:, None] + edges[:-1]]
    descriptor = np.sqrt(np.maximum(bins.reshape(len(seeds), -1), 0) / energy[seeds, None])
    distance, nearby = cKDTree(descriptor).query(descriptor, k=min(NEIGHBORS, len(seeds)), eps=0.15)
    independent = np.abs(seeds[nearby] - seeds[:, None]) >= length
    affinity = np.where(independent, np.exp(-5 * distance), 0).sum(axis=1)
    ranking = np.argsort(-(affinity * np.sqrt(energy[seeds])), kind='stable')
    chosen = []
    for index in ranking:
        if affinity[index] == 0:
            break
        if all(np.linalg.norm(descriptor[index] - descriptor[other]) > 0.12 for other in chosen):
            chosen.append(index)
            if len(chosen) == CANDIDATES:
                break
    return seeds[chosen]


def match_windows(windows, energy, seed, cutoff, minimum_energy):
    """Compare gain-normalized windows and keep the strongest nonoverlapping hits."""
    reference = seed / seed.sum()
    scores = np.zeros(len(windows), dtype=np.float32)
    for start in range(0, len(windows), MATCH_BATCH):
        stop = start + MATCH_BATCH
        mass = energy[start:stop]
        selected = np.flatnonzero(mass >= minimum_energy)
        if not len(selected):
            continue
        profiles = windows[start + selected] / mass[selected, None, None]
        overlap = np.minimum(profiles, reference).sum(axis=(1, 2))
        scores[start + selected] = overlap / (2 - overlap)
    return match_peaks(scores, len(seed), cutoff)


def match_peaks(scores, length, cutoff):
    peaks, _ = find_peaks(np.pad(scores, 1), height=cutoff, distance=length, prominence=MATCH_PROMINENCE)
    return peaks - 1


def fit_pattern(windows, starts, seed):
    patches = windows[starts]
    gains = np.einsum('ijk,jk->i', patches, seed) / np.square(seed).sum()
    core = np.percentile(patches / gains[:, None, None], COMMON_PERCENTILE, axis=0)
    active = np.flatnonzero(core.any(axis=1))
    if not len(active):
        return None
    first, end = active[0], active[-1] + 1
    core, patches = core[first:end], patches[:, first:end]
    power = np.square(core).sum()
    gains = np.einsum('ijk,jk->i', patches, core) / power
    removed = np.minimum(patches, gains[:, None, None] * core).astype(np.float32)
    return Pattern(starts + first, removed)


def best_pattern(residual, cutoff, minimum_match_energy):
    best = None
    best_score = 0
    prefix = np.r_[0, np.cumsum(residual.sum(axis=1), dtype=np.float64)]
    for length in WINDOWS:
        if len(residual) < length * MIN_REPEATS:
            continue
        energy = prefix[length:] - prefix[:-length]
        windows = sliding_window_view(residual, length, axis=0).swapaxes(1, 2)
        minimum_energy = minimum_match_energy * length
        for start in candidate_starts(residual, length, energy, minimum_energy):
            hits = match_windows(windows, energy, windows[start], cutoff, minimum_energy)
            if len(hits) < MIN_REPEATS:
                continue
            candidate = fit_pattern(windows, hits, windows[start])
            if candidate is not None:
                # Break the bias toward packing short hits while still favoring substantial subtraction.
                score = candidate.energy * (candidate.removed.shape[1] / WINDOWS[0]) ** 0.25
                if score > best_score:
                    best, best_score = candidate, score
    return best


def recognize_sequences(features, *, cutoff=0.62, max_patterns=10):
    values = np.asarray(features, dtype=np.float32)
    if values.ndim != 2 or not values.shape[1] or not np.isfinite(values).all() or np.any(values < 0):
        raise ValueError('Connect a nonnegative frames × features matrix')
    peak = values.max(initial=0)
    if peak == 0:
        return np.empty((0, 4), dtype=np.float32)
    residual = values / peak
    initial_energy = residual.sum(dtype=np.float64)
    min_frame_energy = initial_energy / len(residual) * 0.01
    lanes = []
    for pattern in range(1, max_patterns + 1):
        detected = best_pattern(residual, cutoff, min_frame_energy)
        if detected is None or detected.energy < initial_energy * MIN_EXPLAINED:
            break
        length = detected.removed.shape[1]
        indices = detected.starts[:, None] + np.arange(length)
        residual[indices] -= detected.removed
        strength = detected.removed.sum(axis=(1, 2))
        lanes.append(np.column_stack((
            np.full(len(indices), pattern), detected.starts, detected.starts + length, strength / strength.max(),
        )))
    return np.concatenate(lanes).astype(np.float32) if lanes else np.empty((0, 4), dtype=np.float32)


class SequencerRecognition(CNode, AudioUpdatable):
    nodeName = 'OfflineSequencerRecognition'
    map_compatible = False
    signal_port = 'features'
    additional_inputs = {}
    ui = {
        'title': 'Sequencer Recognition',
        'description': 'Find recurring 5-, 15- and 35-frame patterns. Each pattern gets a lane for all its hits.',
        'category': 'features',
        'fields': [
            {'name': 'features', 'control': 'port', 'label': 'Spectral energy'},
            {'name': 'frame_ms', 'control': 'port', 'label': 'Frame duration', 'unit': 'ms'},
            {'name': 'similarity_cutoff', 'control': 'slider', 'label': 'Similarity cutoff'},
            {'name': 'max_patterns', 'control': 'slider', 'label': 'Maximum patterns', 'step': 1},
        ],
        'views': [{'kind': 'sequence-grid', 'data': 'data', 'status': 'grid', 'label': 'Recurring patterns', 'open': True}],
    }

    def __init__(self, features=None, frame_ms=None, similarity_cutoff=0.62, max_patterns=10, alias=None):
        super().__init__(self.nodeName, {
            self.signal_port: {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'frame_ms': {'io': 'in'},
            **self.additional_inputs,
            'data': {'io': 'out', 'untimed': True},
            'grid': {'io': 'out', 'untimed': True, 'internal': True},
        }, alias=alias)
        self.signal = self.init_signal(np.zeros((1, 1)) if features is None else features)
        self.frame_ms = DataElement(self, 'frame_ms', np.array([14.0]) if frame_ms is None else frame_ms)
        self.similarity_cutoff = Parameter(self, 'similarity_cutoff', similarity_cutoff, minimum=.1, maximum=1)
        self.max_patterns = Parameter(self, 'max_patterns', max_patterns, minimum=1, maximum=24, integer=True)
        self.data = DataElement(self, 'data', np.empty((0, 4), dtype=np.float32))
        self.grid = DataElement(self, 'grid', np.zeros(2))

    def init_signal(self, values):
        self.features = DataElement(self, self.signal_port, values)
        return self.features

    def recognize(self):
        return recognize_sequences(self.signal.value, cutoff=self.similarity_cutoff.value,
                                   max_patterns=int(self.max_patterns.value))

    def c_update(self):
        hop = np.asarray(self.frame_ms.value)
        if hop.size != 1 or not np.isfinite(hop).all() or hop.item() <= 0:
            raise ValueError('Frame duration must be positive')
        self.data.value = self.recognize()
        self.grid.value = np.array([len(self.signal.value), hop.item()])
