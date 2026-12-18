import numpy as np


class FftBins:
    """Sample FFT magnitudes on the existing logarithmic frequency grid."""

    def __init__(self, fft_frequencies, low, high, count):
        self.fft_frequencies = fft_frequencies
        self.frequencies = np.geomspace(low, high, count)

    def sample(self, magnitudes):
        return np.interp(self.frequencies, self.fft_frequencies, magnitudes, left=0.0, right=0.0)
