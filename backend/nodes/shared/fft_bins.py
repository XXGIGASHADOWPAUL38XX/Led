import numpy as np


class FftBins:
    """Interpolate amplitudes on a logarithmic grid, preserving leading frame axes."""

    def __init__(self, fft_frequencies, low, high, count):
        self.fft_frequencies = fft_frequencies
        self.frequencies = np.geomspace(low, high, count)
        self.right = np.searchsorted(fft_frequencies, self.frequencies).clip(1, len(fft_frequencies) - 1)
        left, right = fft_frequencies[self.right - 1], fft_frequencies[self.right]
        self.fraction = (self.frequencies - left) / (right - left)

    def sample(self, magnitudes):
        if magnitudes.ndim == 1:
            return np.interp(self.frequencies, self.fft_frequencies, magnitudes)
        left = magnitudes[..., self.right - 1]
        return left + self.fraction * (magnitudes[..., self.right] - left)
