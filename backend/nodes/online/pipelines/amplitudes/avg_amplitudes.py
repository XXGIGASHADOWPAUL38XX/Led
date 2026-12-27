import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import Parameter
from backend.overrides.point_count_node import PointCountNode
from backend.updatable.updatable import AudioUpdatable


class AvgAmplitudesNode(PointCountNode, AudioUpdatable):
    """Measure average spectral amplitude over an inclusive frequency interval."""

    nodeName = 'AvgAmplitudes'
    output_shapes = {'data': (1,)}
    ui = {
        'title': 'Mean Band Level',
        'description': 'Average the spectral levels in a frequency band.',
        'category': 'amplitudes',
        'fields': [
            {'name': 'input_frequencies', 'control': 'port', 'label': 'Frequencies (Hz)'},
            {'name': 'input_amplitudes', 'control': 'port', 'label': 'Amplitudes'},
            {'name': 'frequency_range', 'control': 'interval', 'label': 'Frequency band', 'unit': 'Hz',
             'min': 0, 'max': 20000},
            {'name': 'number_points', 'control': 'slider', 'label': 'Input length', 'hidden': True},
        ],
        'views': [{'kind': 'meter', 'data': 'data', 'label': 'Mean band level'}],
    }

    def __init__(self, input_frequencies=None, input_amplitudes=None, frequency_range=(20, 20000),
                 number_points=None, alias=None):
        terminals = {'input_frequencies': {'io': 'in'}, 'input_amplitudes': {'io': 'in'}, 'data': {'io': 'out'}}
        super().__init__(self.nodeName, terminals, alias=alias)
        self.init_points(number_points, input_frequencies=(input_frequencies, ()), input_amplitudes=(input_amplitudes, ()))
        self.frequency_range = Parameter(self, 'frequency_range', frequency_range, kind='interval')
        self.data = AnalysableElement(self, 'data', np.zeros(1))

    def validate_parameters(self, changes):
        super().validate_parameters(changes)
        low, high = changes.get('frequency_range', self.frequency_range.value)
        if not 0 <= low < high:
            raise ValueError('Choose an ordered, nonnegative frequency band')

    def resize_points(self):
        """The output stays scalar when the spectrum changes size."""

    def c_update(self):
        frequencies = self.input_frequencies.value
        amplitudes = self.input_amplitudes.value
        low, high = self.frequency_range.value
        selected = (low <= frequencies) & (frequencies <= high) & np.isfinite(amplitudes)
        self.data.value[0] = np.mean(amplitudes, where=selected) if selected.any() else 0
