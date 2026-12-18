import numpy as np
from scipy.signal import get_window

from backend.nodes.shared.frame_metrics import fft_magnitudes


class AmplitudeSpectrum:
    """Share the FFT and amplitude scaling across frequency grids."""

    def __init__(self, fft_size, sample_rate, *, periodic=True):
        self.sample_rate = sample_rate
        self.window = get_window('hann', fft_size, fftbins=periodic)
        self.window_sum = self.window.sum()
        self.fft_frequencies = np.fft.rfftfreq(fft_size, d=1 / sample_rate)

    def magnitudes(self, buffer):
        return fft_magnitudes(buffer.reshape(-1, buffer.shape[-1]), self.window)

    def measure(self, buffer, bins, weights):
        scaled = bins.sample(self.magnitudes(buffer)) * weights / self.window_sum
        return 20.0 * np.log10(np.maximum(scaled, 1e-12) + 1)
