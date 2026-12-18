"""Count distinct values in a whole-track analysis output."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class OfflineRecurrence(CNode, AudioUpdatable):
    nodeName = 'OfflineValueRecurrence'
    map_compatible = False
    ui = {
        'title': 'Recurrence',
        'description': 'Return one row per distinct input value, with its count in the second column.',
        'category': 'features',
        'fields': [{'name': 'input_value', 'control': 'port', 'label': 'Input'}],
        'views': [{'kind': 'count-bars', 'data': 'data', 'label': 'Value counts'}],
    }

    def __init__(self, input_value=None, alias=None):
        super().__init__(self.nodeName, {
            'input_value': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'data': {'io': 'out', 'untimed': True},
            'mode': {'io': 'out', 'label': 'Most frequent value', 'untimed': True},
            'values': {'io': 'out', 'untimed': True, 'internal': True},
            'counts': {'io': 'out', 'untimed': True, 'internal': True},
        }, alias=alias)
        self.input_value = DataElement(self, 'input_value', np.empty(0) if input_value is None else input_value)
        self.data = DataElement(self, 'data', np.empty((0, 2)))
        self.mode = DataElement(self, 'mode', np.zeros(1))
        # Saved graphs can still resolve the former separate output terminals.
        self.values = DataElement(self, 'values', np.empty(0))
        self.counts = DataElement(self, 'counts', np.empty(0, dtype=np.intp))
        self.c_update()

    def c_update(self):
        value = np.asarray(self.input_value.value)
        if value.dtype.kind not in 'biuf' or not np.isfinite(value).all():
            raise ValueError('Connect an array of booleans or finite numbers')
        values, counts = np.unique(value, return_counts=True)
        column_counts = counts.astype(np.uint64) if values.dtype.kind == 'u' else counts
        self.data.value = np.column_stack((values, column_counts))
        self.mode.value = values[[counts.argmax()]] if counts.size else np.zeros(1, dtype=values.dtype)
        self.values.value = values
        self.counts.value = counts
