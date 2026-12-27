"""Align a fixed-tempo grid to rhythmic accents in an offline signal."""
from math import ceil

import numpy as np
from scipy.fft import next_fast_len, rfft

from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def refine_beat_tempo(pulse, bpm, frame_ms):
    """Resolve nearby tempos by how consistently transients repeat over the track."""
    duration_ms = len(pulse) * frame_ms
    if duration_ms * bpm < 32 * 60000:
        return bpm
    pulse = pulse - pulse.min(initial=0)
    peak = pulse.max(initial=0)
    if peak == 0:
        return bpm
    envelope = np.log1p(10 * (pulse / peak))
    rises = np.maximum(0, np.diff(envelope, prepend=envelope[0]))
    total = rises.sum()
    if total == 0:
        return bpm

    size = next_fast_len(8 * len(rises))
    spectrum = np.abs(rfft(rises, n=size)) / total
    resolution = 60000 / (size * frame_ms)
    radius = bpm * 0.015
    candidates = np.arange(bpm - radius, bpm + radius, resolution / 4)
    bins = np.arange(len(spectrum))
    strengths = [np.interp(candidates * harmonic / resolution, bins, spectrum, right=0)
                 for harmonic in (1, 2, 4)]
    scores = np.mean(strengths, axis=0)
    winner = scores.argmax()
    return float(np.rint(candidates[winner])) if scores[winner] >= 0.1 else bpm


def validated_pulse(pulse, bpm, frame_ms):
    signal = np.asarray(pulse, dtype=float)
    if signal.ndim != 1 or not np.isfinite(signal).all():
        raise ValueError('Beat Grid needs a one-dimensional finite pulse signal')
    if not np.isfinite(bpm) or bpm < 0 or not np.isfinite(frame_ms) or frame_ms <= 0:
        raise ValueError('Beat Grid needs a nonnegative BPM and a positive frame duration')
    return signal


def beat_indexes(pulse, bpm, frame_ms):
    return _beat_indexes(validated_pulse(pulse, bpm, frame_ms), bpm, frame_ms)


def _beat_indexes(signal, bpm, frame_ms):
    count = len(signal)
    if bpm == 0 or count == 0:
        return np.empty(0, dtype=np.intp)
    period = (60000 / bpm) / frame_ms
    if period < 1:
        raise ValueError('Beat Grid needs at least one frame per beat')
    rises = np.maximum(0, np.diff(signal, prepend=0))
    if period >= count:
        first = rises.argmax()
        return np.array([0, first] if first else [0], dtype=np.intp)

    positions = np.arange(count)
    bins = max(3, ceil(period))
    block_size = min(count, ceil(16 * period))
    # Compare phase support in short sections so rounding the BPM does not smear
    # accents together across a long track.
    phase_bins = np.rint(positions % period * bins / period).astype(np.intp) % bins
    histogram = np.zeros((ceil(count / block_size), bins))
    np.add.at(histogram, (positions // block_size, phase_bins), rises)
    scores = 2 * histogram + np.roll(histogram, 1, axis=1) + np.roll(histogram, -1, axis=1)
    section, winner = np.unravel_index(scores.argmax(), scores.shape)
    neighbors = np.array([-1, 0, 1])
    weights = histogram[section, (winner + neighbors) % bins]
    shift = weights @ neighbors / weights.sum() if weights.any() else 0
    phase = (winner + shift) % bins * period / bins

    # Round each absolute position independently to avoid accumulating frame errors.
    grid = np.rint(phase + np.arange(-1, ceil(count / period)) * period).astype(np.intp)
    return np.concatenate(([0], grid[(grid > 0) & (grid < count)]))


class BeatGrid(CNode, AudioUpdatable):
    """Return beat starts in the same frame coordinates as the pulse input."""

    nodeName = 'OfflineBeatGrid'
    map_compatible = False
    ui = {
        'title': 'Beat Grid',
        'description': 'Align beats to the pulse signal. Optionally refine the supplied BPM using recurring transients across the track.',
        'category': 'features',
        'fields': [{'name': 'pulse', 'control': 'port', 'label': 'Pulse signal'},
                   {'name': 'bpm', 'control': 'port', 'label': 'BPM'},
                   {'name': 'frame_ms', 'control': 'port', 'label': 'Frame duration (ms)'},
                   {'name': 'refine_tempo', 'control': 'switch', 'label': 'Refine tempo'}],
        'views': [{'kind': 'bars', 'data': 'indexes', 'label': 'Beat indices'}],
    }

    def __init__(self, pulse=None, bpm=None, frame_ms=None, alias=None, *, refine_tempo=False):
        super().__init__(self.nodeName, {
            'pulse': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'bpm': {'io': 'in'}, 'frame_ms': {'io': 'in'},
            'indexes': {'io': 'out', 'untimed': True}, 'tempo': {'io': 'out', 'untimed': True},
        }, alias=alias)
        self.pulse = DataElement(self, 'pulse', np.zeros(1) if pulse is None else pulse)
        self.bpm = DataElement(self, 'bpm', np.zeros(1) if bpm is None else bpm)
        self.frame_ms = DataElement(self, 'frame_ms', np.array([10.0]) if frame_ms is None else frame_ms)
        self.refine_tempo = Parameter(self, 'refine_tempo', bool(refine_tempo), kind='boolean')
        self.indexes = DataElement(self, 'indexes', np.empty(0, dtype=np.intp))
        self.tempo = DataElement(self, 'tempo', np.zeros(1))

    def c_update(self):
        bpm = np.asarray(self.bpm.value).item()
        frame_ms = np.asarray(self.frame_ms.value).item()
        pulse = validated_pulse(self.pulse.value, bpm, frame_ms)
        if self.refine_tempo.value:
            bpm = refine_beat_tempo(pulse, bpm, frame_ms)
        self.indexes.value = _beat_indexes(pulse, bpm, frame_ms)
        self.tempo.value = np.array([bpm])
