"""Recognize recurring sequences of full FFT deviations and peel their common magnitudes."""
from dataclasses import dataclass

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from backend.components.elements.parameters import DataElement
from backend.nodes.offline.sequencer_recognition import (
    CANDIDATES, MIN_EXPLAINED, MIN_REPEATS, NEIGHBORS, WINDOWS, SequencerRecognition, match_peaks,
)


SEED_LIMIT = 256


@dataclass(frozen=True)
class SpectrumPattern:
    starts: np.ndarray
    spectrum: np.ndarray
    confidence: np.ndarray

    @property
    def energy(self):
        return float(self.spectrum.sum(dtype=np.float64)) * len(self.starts)


def window_totals(values, length):
    prefix = np.r_[0, np.cumsum(values, dtype=np.float64)]
    return prefix[length:] - prefix[:-length]


def candidate_seeds(windows, energy, norms, eligible):
    indices = np.linspace(0, len(eligible) - 1, min(len(eligible), SEED_LIMIT), dtype=np.intp)
    starts = eligible[indices]
    profiles = windows[starts].reshape(len(starts), -1)
    profiles /= norms[starts, None]
    similarity = profiles @ profiles.T
    independent = np.abs(starts[:, None] - starts) >= windows.shape[1]
    strength = np.where(independent, np.maximum(similarity, 0), 0)
    cutoff = max(0, len(starts) - NEIGHBORS)
    affinity = np.partition(strength, cutoff, axis=1)[:, cutoff:].sum(axis=1)
    ranking = np.argsort(-(affinity * np.sqrt(energy[starts])), kind='stable')
    selected = []
    for index in ranking:
        if affinity[index] == 0:
            break
        if all(similarity[index, other] < 0.94 for other in selected):
            selected.append(index)
            if len(selected) == CANDIDATES:
                break
    return starts[selected]


def aligned_scores(centered, seeds, norms, length):
    """Cosine similarity over all bins at matching frame offsets."""
    offsets = np.arange(length)
    references = centered[seeds[:, None] + offsets].reshape(-1, centered.shape[1])
    # Compute frame products in one batch without materializing every overlapping FFT window.
    products = centered @ references.T
    scores = np.zeros((len(norms), len(seeds)), dtype=np.float32)
    for offset in offsets:
        scores += products[offset:offset + len(norms), offset::length]
    denominator = norms[:, None] * norms[seeds]
    np.divide(scores, denominator, out=scores, where=denominator > 0)
    return np.clip(scores, -1, 1, out=scores)


def common_spectrum(windows, starts):
    """Keep the per-frame, per-bin minimum shared by every aligned hit."""
    core = windows[starts[0]].copy()
    for first in range(1, len(starts), 32):
        chunk = windows[starts[first:first + 32]]
        np.minimum(core, chunk.min(axis=0), out=core)
    return core


def best_spectrum_pattern(residual, cutoff, minimum_frame_mass, minimum_removal):
    # Recenter the entire remaining track before comparing the next set of windows.
    average = residual.mean(axis=0, dtype=np.float64).astype(np.float32)
    centered = residual - average
    power = np.einsum('ij,ij->i', centered, centered)
    mass = centered.sum(axis=1, where=centered > 0)
    best = None
    best_score = 0
    for length in WINDOWS:
        if len(residual) < length * MIN_REPEATS:
            continue
        energy = window_totals(mass, length)
        norms = np.sqrt(np.maximum(window_totals(power, length), 0)).astype(np.float32)
        eligible = np.flatnonzero((energy >= minimum_frame_mass * length) & (norms > 0))
        if len(eligible) < MIN_REPEATS:
            continue
        windows = sliding_window_view(centered, length, axis=0).swapaxes(1, 2)
        spectra = sliding_window_view(residual, length, axis=0).swapaxes(1, 2)
        seeds = candidate_seeds(windows, energy, norms, eligible)
        if not len(seeds):
            continue
        scores = aligned_scores(centered, seeds, norms, length)
        scores[energy < minimum_frame_mass * length] = 0
        for trace in scores.T:
            hits = match_peaks(trace, length, cutoff)
            if len(hits) < MIN_REPEATS:
                continue
            core = common_spectrum(spectra, hits)
            # Only peel shared energy above the background; quiet gaps can also match.
            core[core <= average] = 0
            active = np.flatnonzero(core.any(axis=1))
            if not len(active):
                continue
            first, end = active[0], active[-1] + 1
            pattern = SpectrumPattern(hits + first, core[first:end], trace[hits])
            removed = pattern.energy
            score = removed * ((end - first) / WINDOWS[0]) ** 0.25
            if removed >= minimum_removal and score > best_score:
                best, best_score = pattern, score
    return best


def recognize_fft_sequences(amplitudes, *, cutoff=0.62, max_patterns=10):
    amplitudes = np.asarray(amplitudes, dtype=np.float32)
    if (amplitudes.ndim != 2 or not amplitudes.shape[1]
            or not np.isfinite(amplitudes).all() or np.any(amplitudes < 0)):
        raise ValueError('Connect a nonnegative frames × FFT bins matrix')
    peak = amplitudes.max(initial=0)
    if peak == 0:
        return np.empty((0, 4), dtype=np.float32)
    residual = amplitudes / peak
    initial_mass = residual.sum(dtype=np.float64)
    minimum_frame_mass = initial_mass / len(residual) * 0.01
    minimum_removal = initial_mass * MIN_EXPLAINED
    lanes = []
    for lane in range(1, max_patterns + 1):
        pattern = best_spectrum_pattern(residual, cutoff, minimum_frame_mass, minimum_removal)
        if pattern is None:
            break
        length = len(pattern.spectrum)
        indices = pattern.starts[:, None] + np.arange(length)
        residual[indices] -= pattern.spectrum
        lanes.append(np.column_stack((np.full(len(indices), lane), pattern.starts, pattern.starts + length,
                                      pattern.confidence)))
    return np.concatenate(lanes).astype(np.float32) if lanes else np.empty((0, 4), dtype=np.float32)


class FeatureSequencerRecognition(SequencerRecognition):
    nodeName = 'OfflineFeatureSequencerRecognition'
    signal_port = 'amplitudes'
    additional_inputs = {name: {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True}
                         for name in ('features', 'frequencies')}
    ui = {
        **SequencerRecognition.ui,
        'title': 'FFT Sequencer Recognition',
        'description': 'Compare full FFT frames relative to the track average, then subtract each recurring pattern.',
        'fields': [
            {'name': 'amplitudes', 'control': 'port', 'label': 'Full FFT amplitudes'},
            *SequencerRecognition.ui['fields'][1:],
            *[{'name': name, 'control': 'port', 'hidden': True} for name in ('features', 'frequencies')],
        ],
    }

    def __init__(self, features=None, frame_ms=None, similarity_cutoff=0.62, max_patterns=10, alias=None,
                 amplitudes=None, frequencies=None):
        super().__init__(amplitudes, frame_ms, similarity_cutoff, max_patterns, alias)
        # Accept the previous template's connections when opening saved graphs.
        self.features = DataElement(self, 'features', np.zeros((1, 1)) if features is None else features)
        self.frequencies = DataElement(self, 'frequencies', np.zeros(1) if frequencies is None else frequencies)

    def init_signal(self, values):
        self.amplitudes = DataElement(self, self.signal_port, values)
        return self.amplitudes

    def recognize(self):
        return recognize_fft_sequences(self.signal.value, cutoff=self.similarity_cutoff.value,
                                       max_patterns=int(self.max_patterns.value))
