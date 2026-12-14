import numpy as np
from scipy.signal import get_window


class AmplitudeSpectrum:
    """Share the FFT and amplitude scaling across frequency grids."""

    def __init__(self, fft_size, sample_rate, *, periodic=True):
        self.sample_rate = sample_rate
        self.window = get_window('hann', fft_size, fftbins=periodic)
        self.window_sum = self.window.sum()
        self.fft_frequencies = np.fft.rfftfreq(fft_size, d=1 / sample_rate)

    def magnitudes(self, buffer):
        fft = np.fft.rfft(buffer * self.window)
        return np.abs(fft).reshape(-1, fft.shape[-1]).mean(axis=0)

    def measure(self, buffer, bins, weights):
        scaled = bins.sample(self.magnitudes(buffer)) * weights / self.window_sum
        return 20.0 * np.log10(np.maximum(scaled, 1e-12) + 1)
