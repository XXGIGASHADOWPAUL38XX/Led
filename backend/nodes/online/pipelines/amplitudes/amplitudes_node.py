from backend.components.elements.parameters import Parameter, DataElement, validate_shape
import numpy as np

from config import FFT_SIZE, FREQ_BINS, MAX_FREQUENCY, MIN_FREQUENCY, SAMPLE_RATE
from backend.updatable.updatable import AudioUpdatable

from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.nodes.online.stream.audio_source import stream_player_for_output
from backend.overrides.array_input_node import ArrayInputNode

from .amplitude_spectrum import AmplitudeSpectrum
from .fft_bins import FftBins
from .note_bins import NOTE_COUNT, NOTE_FREQUENCIES, NoteBins


FFT_BINS = 'fft_bins'
NOTES = 'notes'
LINEAR_FFT = 'linear_fft'
LEVEL = 'level'
MAGNITUDE = 'magnitude'
MODES = {'FFT bins': FFT_BINS, f'Notes · {NOTE_COUNT} bins': NOTES, 'Linear FFT': LINEAR_FFT}
FFT_ONLY = {'field': 'mode', 'value': FFT_BINS}


class AmplitudesNode(ArrayInputNode, AudioUpdatable):
    """Measure an audio window on a logarithmic grid or 120 semitone bands."""

    nodeName = "Amplitudes"
    output_sizes = {port: ('freq_bins', ()) for port in ('frequencies', 'data')}
    ui = {
        "title": "Amplitudes",
        "description": "Measure amplitudes in FFT bins or musical notes from C0 through B9.",
        "category": "amplitudes",
        "fields": [
            {"name": "output_scale", "label": "Output scale", "control": "select", "rebuild": True},
            {"name": "mode", "control": "segmented", "label": "Spectrum mode", "rebuild": True},
            {"name": "shape", "control": "shape", "label": "Input shape", "rebuild": True},
            {"name": "buffer", "control": "port"},
            {
                "name": "min_frequency",
                "control": "slider",
                "label": "Min frequency",
                "unit": "Hz",
                "scale": "logarithmic",
                "visibleWhen": FFT_ONLY,
            },
            {
                "name": "max_frequency", "control": "slider", "label": "Max frequency",
                "unit": "Hz", "visibleWhen": FFT_ONLY,
            },
            {"name": "fft_size", "hidden": True, "control": "slider", "label": "FFT size", "rebuild": True},
            {"name": "freq_bins", "control": "slider", "label": "Bins", "rebuild": True, "visibleWhen": FFT_ONLY},
            {"name": "powering", "control": "slider", "label": "Weighting"},
        ],
        "views": [
            {"kind": "bars", "data": "frequencies", "label": "Frequencies", "open": False},
            {
                "kind": "bars",
                "data": "data",
                "label": "Data",
                "open": True,
                "xScale": "logarithmic",
                "xMinField": "min_frequency",
                "xMaxField": "max_frequency",
                "unit": "Hz",
            },
        ],
    }

    def __init__(
            self,
            buffer: np.ndarray | None = None,
            min_frequency: int | float = MIN_FREQUENCY,
            max_frequency: int | float = MAX_FREQUENCY,
            fft_size: int = FFT_SIZE,
            freq_bins: int = FREQ_BINS,
            powering: int | float = 0.5,
            alias: str | None = None,
            shape=None,
            mode: str = FFT_BINS,
        output_scale: str = LEVEL,
    ) -> None:
        terminals = {
            "buffer": {"io": "in"},
            "frequencies": {"io": "out"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)

        if mode not in MODES.values():
            raise ValueError('Unknown amplitudes mode')
        if output_scale not in {LEVEL, MAGNITUDE}:
            raise ValueError('Unknown spectrum output scale')
        self.output_scale = Parameter(self, 'output_scale', output_scale, kind='choice',
                                      choices={'Level': LEVEL, 'Magnitude': MAGNITUDE})
        fft_mode = mode == FFT_BINS
        self.mode = Parameter(self, 'mode', mode, kind='choice', choices=MODES)
        self.freq_bins = Parameter(self, 'freq_bins', freq_bins if fft_mode else (NOTE_COUNT if mode == NOTES else (fft_size // 2 + 1)),
                                   minimum=1, maximum=32769 if mode == LINEAR_FFT else 4096, integer=True, editable=fft_mode)
        self.init_array_input('buffer', buffer, shape, (2, fft_size))
        self.fft_size = Parameter(self, 'fft_size', self.shape.value[-1], minimum=16, maximum=65536, integer=True)
        self.spectrum = AmplitudeSpectrum(self.fft_size.value, self.sample_rate, periodic=mode != LINEAR_FFT)
        if fft_mode:
            low, high = min_frequency, max_frequency
        elif mode == NOTES:
            low, high = NOTE_FREQUENCIES[[0, -1]]
        else:
            low, high = 20, min(20000, self.sample_rate / 2)
        self.min_frequency = Parameter(self, 'min_frequency', low, minimum=20 if fft_mode else 0,
                                       maximum=20000, editable=fft_mode)
        self.max_frequency = Parameter(self, 'max_frequency', high, minimum=20, maximum=20000, editable=fft_mode)
        self.powering = Parameter(self, 'powering', powering, minimum=0, maximum=3)
        self.bins = self._frequency_bins()
        self.frequencies = DataElement(self, 'frequencies', ElementValue(self.bins.frequencies))
        self.weights = self.bins.frequencies ** self.powering.value
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(self.bins.frequencies.shape)))

    def shape_bindings(self, bound_inputs, parameters):
        rules = super().shape_bindings(bound_inputs, parameters)
        if parameters.get('mode', FFT_BINS) != FFT_BINS:
            return {name: ports for name, ports in rules.items() if name != 'freq_bins'}
        return rules

    @classmethod
    def derived_output_shapes(cls, parameters, sizes):
        mode = parameters.get('mode', FFT_BINS)
        if mode == NOTES:
            return dict.fromkeys(cls.output_sizes, (NOTE_COUNT,))
        if mode == LINEAR_FFT and sizes.get('shape'):
            return dict.fromkeys(cls.output_sizes, (sizes['shape'][-1] // 2 + 1,))
        return {}

    def _frequency_bins(self):
        frequencies = self.spectrum.fft_frequencies
        if self.mode.value == LINEAR_FFT:
            return LinearBins(frequencies)
        if self.mode.value == NOTES:
            return NoteBins(frequencies)
        return FftBins(frequencies, self.min_frequency.value, self.max_frequency.value, self.freq_bins.value)

    @property
    def window(self):
        return self.spectrum.window

    @property
    def sample_rate(self):
        player = stream_player_for_output(self.buffer._value_source)
        return int(player.sample_rate.value) if player is not None else SAMPLE_RATE

    def validate_parameters(self, changes):
        super().validate_parameters(changes)
        if "mode" in changes:
            raise ValueError("Configure the graph to switch spectrum mode")
        shape = validate_shape(changes.get("shape", self.shape.value))
        if shape[-1] < 16:
            raise ValueError("FFT input requires at least 16 samples")
        low = changes.get("min_frequency", self.min_frequency.value)
        high = changes.get("max_frequency", self.max_frequency.value)
        fft_size = changes.get("fft_size", self.fft_size.value)
        if self.mode.value == FFT_BINS and not 0 < low < high <= self.sample_rate / 2:
            raise ValueError("Frequency bounds must be ordered and below Nyquist")
        if self.buffer._value_source is not None and self.buffer.value.shape[-1] != fft_size:
            raise ValueError("FFT size must match the connected audio buffer")

    def parameters_changed(self, name):
        if name == "shape":
            if self._placeholder and self.buffer._value_source is None:
                self.buffer.value = np.zeros(self.shape.value)
            self.fft_size.value = self.shape.value[-1]
        elif name == "fft_size":
            self.shape.value = (*self.shape.value[:-1], int(self.fft_size.value))
        if self.buffer._value_source is None and self.buffer.value.shape != self.shape.value:
            self.buffer.value = np.zeros(self.shape.value)
        rate = self.sample_rate
        rebuild_spectrum = self.fft_size.value != self.spectrum.window.size or rate != self.spectrum.sample_rate
        if rebuild_spectrum:
            self.spectrum = AmplitudeSpectrum(self.fft_size.value, rate, periodic=self.mode.value != LINEAR_FFT)
        if rebuild_spectrum or name != "powering":
            self.bins = self._frequency_bins()
            self.frequencies.value = self.bins.frequencies
            if self.data.value.shape != self.bins.frequencies.shape:
                self.data.value = np.zeros(self.bins.frequencies.shape)
        self.weights = self.bins.frequencies ** self.powering.value

    def c_update(self):
        self.buffer_to_amplitudes()

    def buffer_to_amplitudes(self):
        if self.sample_rate != self.spectrum.sample_rate:
            self.parameters_changed("sample_rate")
        if self.output_scale.value == LEVEL:
            self.data.value[:] = self.spectrum.measure(self.buffer.value, self.bins, self.weights)
        else:
            magnitudes = self.bins.sample(self.spectrum.magnitudes(self.buffer.value))
            self.data.value[:] = magnitudes if self.mode.value == LINEAR_FFT else magnitudes / self.spectrum.window_sum


class LinearBins:
    def __init__(self, frequencies):
        self.frequencies = frequencies

    @staticmethod
    def sample(magnitudes):
        return magnitudes
