"""Convert the BPM search interval to one- and two-beat comparison lags."""
from math import floor

import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.transforms.offline.window import offline_window
from backend.updatable.updatable import AudioUpdatable


class TempoWindow(CNode, AudioUpdatable):
    nodeName = 'OfflineTempoWindow'
    map_compatible = False
    ui = {
        'title': 'Tempo Window',
        'description': 'Shift features by the frame lags for one- and two-beat repeats within the BPM range.',
        'category': 'offline',
        'fields': [{'name': 'features', 'control': 'port'},
                   {'name': 'bpm_range', 'control': 'port', 'label': 'BPM range'},
                   {'name': 'frame_ms', 'control': 'port', 'label': 'Frame duration (ms)'}],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Shifted features'},
                  {'kind': 'bars', 'data': 'first_lag', 'label': 'First lag'},
                  {'kind': 'bars', 'data': 'single_beat_limit', 'label': 'Maximum one-beat lag'}],
    }

    def __init__(self, features=None, bpm_range=None, frame_ms=None, alias=None):
        super().__init__(self.nodeName, {
            'features': {'io': 'in', 'adaptiveShape': True}, 'bpm_range': {'io': 'in'}, 'frame_ms': {'io': 'in'},
            'data': {'io': 'out'}, 'first_lag': {'io': 'out', 'untimed': True},
            'single_beat_limit': {'io': 'out', 'untimed': True},
        }, alias=alias)
        self.features = DataElement(self, 'features', np.zeros((1, 1)) if features is None else features)
        self.bpm_range = DataElement(self, 'bpm_range', np.array([80, 160]) if bpm_range is None else bpm_range)
        self.frame_ms = DataElement(self, 'frame_ms', np.array([14.0]) if frame_ms is None else frame_ms)
        self.data = DataElement(self, 'data', None)
        self.first_lag = DataElement(self, 'first_lag', None)
        self.single_beat_limit = DataElement(self, 'single_beat_limit', None)
        bounds = np.asarray(self.bpm_range.value, dtype=float)
        hop = float(np.asarray(self.frame_ms.value).item())
        if bounds.shape != (2,) or not np.isfinite(bounds).all() or bounds[0] <= 0 or bounds[1] != 2 * bounds[0]:
            raise ValueError('Tempo Window needs a positive BPM range with a 2:1 ratio')
        if not np.isfinite(hop) or hop <= 0:
            raise ValueError('Tempo Window needs a positive frame duration')
        low, high = bounds
        limit = 60000 / (low * hop)
        first = floor(60000 / (high * hop)) + 1
        last = floor(2 * limit)
        if last < first or last > 1000:
            raise ValueError('Tempo Window needs between 1 and 1000 frames of lag')
        self.first_lag.value = np.array([first])
        self.single_beat_limit.value = np.array([limit])
        self.window = offline_window({'start': first, 'end': last}, self.features.shape)
        self.c_update()

    def c_update(self):
        self.data.value = self.window(np.asarray(self.features.value), True)
