import numpy as np

from config import FFT_SIZE, SAMPLE_RATE
from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement
from backend.nodes.online.stream.audio_source import stream_player_for_output
from backend.nodes.shared.amplitude_spectrum import (
    DEFAULT_WEIGHTING, FFT_BINS, LEVEL, NOTES, SPECTRUM_FIELDS, SpectrumControls,
)
from backend.nodes.shared.note_bins import NOTE_COUNT
from backend.overrides.array_input_node import ArrayInputNode
from backend.updatable.updatable import AudioUpdatable


class AmplitudesNode(SpectrumControls, ArrayInputNode, AudioUpdatable):
    nodeName = 'Amplitudes'
    fft_size_limits = (16, 65536)
    output_sizes = {port: ('freq_bins', ()) for port in ('frequencies', 'data')}
    ui = {
        'title': 'Amplitudes', 'description': 'Measure the frequency spectrum of an audio window.',
        'category': 'amplitudes', 'fields': [
            {'name': 'shape', 'control': 'shape', 'label': 'Input shape', 'rebuild': True},
            *SPECTRUM_FIELDS,
        ], 'views': [
            {'kind': 'bars', 'data': 'frequencies', 'label': 'Frequencies', 'unit': 'Hz'},
            {'kind': 'bars', 'data': 'data', 'label': 'Data', 'xScale': 'logarithmic',
             'xMinField': 'min_frequency', 'xMaxField': 'max_frequency', 'unit': 'Hz'},
        ],
    }

    def __init__(
        self, buffer=None, min_frequency=None, max_frequency=None, fft_size=FFT_SIZE, freq_bins=None,
        powering=DEFAULT_WEIGHTING, alias=None, shape=None, mode=FFT_BINS, output_scale=LEVEL, sample_rate=None,
    ):
        super().__init__(self.nodeName, {'buffer': {'io': 'in'}, 'sample_rate': {'io': 'in'},
                                        'frequencies': {'io': 'out'}, 'data': {'io': 'out'}}, alias=alias)
        self.init_array_input('buffer', buffer, shape, (2, fft_size))
        self.init_spectrum_input(self.shape.value[-1], sample_rate)
        self.explicit_rate = sample_rate is not None
        self.init_spectrum_controls(self.fft_size.value, self.resolved_rate, mode, output_scale,
                                    min_frequency, max_frequency, freq_bins, powering)
        self.frequencies = DataElement(self, 'frequencies', self.bins.frequencies)
        self.data = AnalysableElement(self, 'data', np.zeros(self.bins.frequencies.shape))

    def shape_bindings(self, bound_inputs, parameters):
        rules = super().shape_bindings(bound_inputs, parameters)
        if parameters.get('mode', FFT_BINS) != FFT_BINS:
            return {name: ports for name, ports in rules.items() if name != 'freq_bins'}
        return rules

    @classmethod
    def derived_output_shapes(cls, parameters, sizes):
        if parameters.get('mode', FFT_BINS) == NOTES:
            return dict.fromkeys(cls.output_sizes, (NOTE_COUNT,))
        return {}

    @property
    def window(self):
        return self.spectrum.window

    @property
    def resolved_rate(self):
        if self.explicit_rate or self.sample_rate._value_source is not None:
            return super().resolved_rate
        player = stream_player_for_output(self.buffer._value_source)
        return int(player.sample_rate.value) if player is not None else SAMPLE_RATE

    def validate_parameters(self, changes):
        shape = super().validate_parameters(changes)
        fft_size = changes.get('fft_size', shape[-1])
        low, high = self.fft_size_limits
        if not low <= fft_size <= high:
            raise ValueError('FFT input requires 16–65,536 samples')
        if self.buffer._value_source is not None and self.buffer.value.shape[-1] != fft_size:
            raise ValueError('FFT size must match the connected audio buffer')

    def parameters_changed(self, name):
        if name == 'shape':
            self.fft_size.value = self.shape.value[-1]
        elif name == 'fft_size':
            self.shape.value = (*self.shape.value[:-1], int(self.fft_size.value))
        if self.buffer._value_source is None and self.buffer.value.shape != self.shape.value:
            self.buffer.value = np.zeros(self.shape.value)
        super().parameters_changed(name)

    def c_update(self):
        self.buffer_to_amplitudes()

    def buffer_to_amplitudes(self):
        if self.resolved_rate != self.spectrum.sample_rate:
            self.parameters_changed('sample_rate')
        buffer = self.buffer.value
        self.data.value[:] = self.process_spectrum(buffer.reshape(-1, buffer.shape[-1]))
