"""Shared amplitude settings and FFT processing for live and whole-track inputs."""
import numpy as np
from scipy.signal import get_window

from config import FREQ_BINS, MAX_FREQUENCY, MIN_FREQUENCY, SAMPLE_RATE
from backend.components.elements.parameters import DataElement, Parameter

from .fft_bins import FftBins
from .frame_metrics import fft_magnitudes
from .note_bins import NOTE_COUNT, NOTE_FREQUENCIES, NoteBins


FFT_BINS = 'fft_bins'
NOTES = 'notes'
LEVEL = 'level'
MAGNITUDE = 'magnitude'
DEFAULT_WEIGHTING = 0.5
MODES = {'FFT bins': FFT_BINS, f'Notes · {NOTE_COUNT} bins': NOTES}
SCALES = {'Level (log)': LEVEL, 'Magnitude': MAGNITUDE}

BUFFER_FIELD = {'name': 'buffer', 'control': 'port'}
SAMPLE_RATE_FIELD = {'name': 'sample_rate', 'control': 'port', 'unit': 'Hz'}
FFT_SIZE_FIELD = {'name': 'fft_size', 'hidden': True, 'control': 'slider', 'label': 'FFT size', 'rebuild': True}
SPECTRUM_FIELDS = [
    {'name': 'output_scale', 'label': 'Output scale', 'control': 'select', 'rebuild': True},
    {'name': 'mode', 'label': 'Spectrum mode', 'control': 'segmented', 'rebuild': True},
    BUFFER_FIELD,
    SAMPLE_RATE_FIELD,
    FFT_SIZE_FIELD,
    {'name': 'min_frequency', 'label': 'Min frequency', 'control': 'slider', 'unit': 'Hz', 'rebuild': True},
    {'name': 'max_frequency', 'label': 'Max frequency', 'control': 'slider', 'unit': 'Hz', 'rebuild': True},
    {'name': 'freq_bins', 'label': 'Bins', 'control': 'slider', 'rebuild': True},
    {'name': 'powering', 'label': 'Weighting', 'control': 'slider',
     'visibleWhen': {'field': 'output_scale', 'value': LEVEL}},
]


def read_rate(value):
    rate = np.asarray(value)
    if rate.size != 1 or not np.isfinite(rate).all() or rate.item() < 1:
        raise ValueError('Sample rate must be a positive number')
    return int(rate.item())


class AmplitudeSpectrum:
    def __init__(self, fft_size, sample_rate):
        self.sample_rate = sample_rate
        self.window = get_window('hann', fft_size)
        self.window_sum = self.window.sum()
        # A one-sample offline preview still needs a nonzero frequency bin.
        self.fft_size = max(2, fft_size)
        self.fft_frequencies = np.fft.rfftfreq(self.fft_size, d=1 / sample_rate)

    def magnitudes(self, buffer):
        return fft_magnitudes(buffer, self.window, self.fft_size)

    def scale(self, magnitudes, output_scale, weights):
        if output_scale == LEVEL:
            scaled = magnitudes * weights / self.window_sum
            return 20.0 * np.log10(np.maximum(scaled, 1e-12) + 1)
        return magnitudes / self.window_sum


class SpectrumControls:
    """Own the identical parameters, bin selection, and scaling used by both nodes."""

    input_shapes = {'sample_rate': (1,)}
    fft_size_limits = (1, None)

    @staticmethod
    def migrate_graph(node, graph):
        parameters = node.get('parameters', {})
        if parameters.get('mode') == 'linear_fft':
            parameters['mode'] = FFT_BINS
            if parameters.get('min_frequency') == 0:
                parameters.pop('min_frequency')

    def init_spectrum_input(self, size, sample_rate):
        low, high = self.fft_size_limits
        self.fft_size = Parameter(self, 'fft_size', size, minimum=low, maximum=high, integer=True)
        valid, error = self.fft_size.check_value(size)
        if not valid:
            raise ValueError(error)
        self.sample_rate = DataElement(self, 'sample_rate', np.array([SAMPLE_RATE]) if sample_rate is None else sample_rate)

    def init_spectrum_controls(self, size, rate, mode, output_scale, min_frequency, max_frequency, freq_bins, powering):
        if mode not in MODES.values() or output_scale not in SCALES.values():
            raise ValueError('Unknown spectrum mode or output scale')
        notes = mode == NOTES
        self.mode = Parameter(self, 'mode', mode, kind='choice', choices=MODES)
        self.output_scale = Parameter(self, 'output_scale', output_scale, kind='choice', choices=SCALES)
        self.powering = Parameter(self, 'powering', powering, minimum=0, maximum=3)
        self.spectrum = AmplitudeSpectrum(size, rate)
        low, high = self.default_bounds()
        self.default_bounds_fields = {name for name, value in (
            ('min_frequency', min_frequency), ('max_frequency', max_frequency),
        ) if value is None}
        self.min_frequency = Parameter(
            self, 'min_frequency', low if notes or min_frequency is None else min_frequency,
            minimum=0.001, maximum=max(high, rate / 2), editable=not notes,
        )
        self.max_frequency = Parameter(
            self, 'max_frequency', high if notes or max_frequency is None else max_frequency,
            minimum=0, maximum=max(MAX_FREQUENCY, rate / 2, max_frequency or high), editable=not notes,
        )
        count = NOTE_COUNT if notes else FREQ_BINS if freq_bins is None else freq_bins
        self.freq_bins = Parameter(self, 'freq_bins', count, minimum=1, maximum=4096,
                                   integer=True, editable=not notes)
        valid, error = self.freq_bins.check_value(count)
        if not valid:
            raise ValueError(error)
        self.rebuild_bins()

    def default_bounds(self):
        if self.mode.value == NOTES:
            return NOTE_FREQUENCIES[[0, -1]]
        rate = self.spectrum.sample_rate
        return min(MIN_FREQUENCY, rate / 4), min(MAX_FREQUENCY, rate / 2)

    def validate_bounds(self, changes, rate):
        if self.mode.value == NOTES:
            return
        low = changes.get('min_frequency', self.min_frequency.value)
        high = changes.get('max_frequency', self.max_frequency.value)
        size = max(2, int(changes.get('fft_size', self.fft_size.value)))
        nyquist_bin = (size // 2) * rate / size
        if not 0 < low < min(high, nyquist_bin):
            raise ValueError('Minimum frequency must be positive and below the usable maximum frequency')

    @property
    def resolved_rate(self):
        return read_rate(self.sample_rate.value)

    def validate_parameters(self, changes):
        result = super().validate_parameters(changes)
        if 'mode' in changes:
            raise ValueError('Configure the graph to switch spectrum mode')
        self.validate_bounds(changes, self.resolved_rate)
        return result

    def rebuild_bins(self):
        rate = self.spectrum.sample_rate
        self.validate_bounds({}, rate)
        native = self.spectrum.fft_frequencies
        if self.mode.value == NOTES:
            self.bins = NoteBins(native)
        else:
            high = min(self.max_frequency.value, native[-1])
            self.bins = FftBins(native, self.min_frequency.value, high, int(self.freq_bins.value))
        self.update_weights()

    def update_weights(self):
        self.weights = self.bins.frequencies ** self.powering.value

    def parameters_changed(self, name):
        self.default_bounds_fields.discard(name)
        size, rate = int(self.fft_size.value), self.resolved_rate
        refresh = size != self.spectrum.window.size or rate != self.spectrum.sample_rate
        if refresh:
            self.spectrum = AmplitudeSpectrum(size, rate)
            low, high = self.default_bounds()
            for field, value in ((self.min_frequency, low), (self.max_frequency, high)):
                if field.name in self.default_bounds_fields:
                    field.value = value
            self.min_frequency.maximum = max(high, rate / 2)
            self.max_frequency.maximum = max(high, rate / 2, self.max_frequency.value)
        if refresh or name != 'powering':
            self.rebuild_bins()
            self.frequencies.value = self.bins.frequencies
            data = self.data.value
            shape = (*data.shape[:-1], len(self.bins.frequencies))
            if data.shape != shape:
                self.data.value = np.zeros(shape, dtype=data.dtype)
        else:
            self.update_weights()

    def process_spectrum(self, windows):
        magnitudes = self.bins.sample(self.spectrum.magnitudes(windows))
        return self.spectrum.scale(magnitudes, self.output_scale.value, self.weights)
