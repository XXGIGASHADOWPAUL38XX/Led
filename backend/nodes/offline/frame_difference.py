"""Absolute frame differences on a uniformly sampled feature array."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class OfflineFrameDifference(CNode, AudioUpdatable):
    nodeName = 'OfflineFrameDifference'
    playback_sources = {'data': 'values'}
    ui = {
        'title': 'Absolute Frame Difference',
        'description': 'Measure absolute change along the last axis. The first frame has zero change.',
        'category': 'offline',
        'fields': [{'name': 'values', 'control': 'port'}],
        'views': [{'kind': 'history', 'data': 'data', 'label': 'Frame differences'}],
    }

    def __init__(self, values=None, alias=None):
        super().__init__(self.nodeName, {'values': {'io': 'in', 'adaptiveShape': True}, 'data': {'io': 'out'}}, alias=alias)
        self.values = DataElement(self, 'values', np.zeros(1) if values is None else values)
        self.data = DataElement(self, 'data', np.zeros_like(self.values.value, dtype=np.float32))

    def validate_parameters(self, changes):
        values = np.asarray(self.values.value)
        if values.ndim == 0 or values.dtype.kind not in 'biuf':
            raise ValueError('Connect a numeric array with frames on its last axis')

    def c_update(self):
        values = self.values.value
        differences = self.data.value[..., 1:]
        np.subtract(values[..., 1:], values[..., :-1], dtype=np.float32, out=differences)
        np.abs(differences, out=differences)
