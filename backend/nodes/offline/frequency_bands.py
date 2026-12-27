"""Average FFT bins across logarithmically equal frequency bands."""
import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.offline.frame_features import frame_batches
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def frequency_band_edges(frequencies, count):
    return np.searchsorted(frequencies, np.geomspace(20, 20000, count + 1))


def band_means(amplitudes, edges):
    values = np.zeros((len(amplitudes), len(edges) - 1), dtype=np.float32)
    for band, (left, right) in enumerate(zip(edges, edges[1:])):
        if left < right:
            values[:, band] = amplitudes[:, left:right].mean(axis=1)
    return values


class OfflineFrequencyBands(CNode, AudioUpdatable):
    nodeName = 'OfflineFrequencyBands'
    map_compatible = False
    playback_sources = {'data': 'amplitudes'}
    ui = {
        'title': 'Frequency Bands',
        'description': 'Average FFT bins in logarithmically spaced bands from 20 Hz to 20 kHz.',
        'category': 'features',
        'fields': [
            *[{'name': name, 'control': 'port'} for name in ('amplitudes', 'frequencies')],
            {'name': 'count', 'control': 'slider', 'label': 'Bands', 'step': 1, 'rebuild': True},
            {'name': 'power', 'control': 'switch', 'label': 'Power spectrum'},
        ],
        'views': [{'kind': 'history', 'data': 'data', 'label': 'Band averages'}],
    }

    def __init__(self, amplitudes=None, frequencies=None, alias=None, count=5, power=False):
        super().__init__(self.nodeName, {
            'amplitudes': {'io': 'in', 'adaptiveShape': True},
            'frequencies': {'io': 'in', 'adaptiveShape': True},
            'data': {'io': 'out'},
        }, alias=alias)
        self.amplitudes = DataElement(self, 'amplitudes', np.zeros((1, 2)) if amplitudes is None else amplitudes)
        self.frequencies = DataElement(self, 'frequencies', np.array([0, 1000]) if frequencies is None else frequencies)
        self.count = Parameter(self, 'count', count, minimum=1, maximum=64, integer=True)
        self.power = Parameter(self, 'power', power, kind='boolean')
        self.data = DataElement(self, 'data', np.zeros((len(self.amplitudes.value), int(count)), dtype=np.float32))

    def c_update(self):
        amplitudes, frequencies = self.amplitudes.value, self.frequencies.value
        if (amplitudes.ndim != 2 or frequencies.shape != (amplitudes.shape[1],)
                or not np.isfinite(frequencies).all() or np.any(np.diff(frequencies) <= 0)):
            raise ValueError('Connect FFT magnitudes and their increasing frequency bins')
        edges = frequency_band_edges(frequencies, int(self.count.value))
        for batch in frame_batches(len(amplitudes)):
            values = amplitudes[batch]
            self.data.value[batch] = band_means(np.square(values) if self.power.value else values, edges)
