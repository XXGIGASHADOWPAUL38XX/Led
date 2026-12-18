import numpy as np


NOTE_COUNT = 120


def _frequency(note):
    return 440.0 * np.exp2((note - 69) / 12)


NOTE_FREQUENCIES = _frequency(12 + np.arange(NOTE_COUNT))
NOTE_EDGES = _frequency(11.5 + np.arange(NOTE_COUNT + 1))


class NoteBins:
    """Average FFT magnitudes weighted by their overlap with each semitone."""

    def __init__(self, fft_frequencies):
        self.frequencies = NOTE_FREQUENCIES.copy()
        edges = NOTE_EDGES
        half_bin = fft_frequencies[1] / 2
        left, right = fft_frequencies - half_bin, fft_frequencies + half_bin
        starts = np.searchsorted(right, edges[:-1], side='right')
        stops = np.searchsorted(left, edges[1:], side='left')
        self.notes = np.repeat(np.arange(NOTE_COUNT), stops - starts)
        self.bins = np.concatenate([np.arange(start, stop) for start, stop in zip(starts, stops)])
        overlap = np.minimum(right[self.bins], edges[self.notes + 1]) - np.maximum(left[self.bins], edges[self.notes])
        self.weights = overlap / np.diff(edges)[self.notes]

    def sample(self, magnitudes):
        return np.bincount(self.notes, weights=magnitudes[self.bins] * self.weights, minlength=NOTE_COUNT)
