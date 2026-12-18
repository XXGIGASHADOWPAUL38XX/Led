"""Measure the spacing between events in a whole-track signal."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class OfflineNonzeroDistances(CNode, AudioUpdatable):
    nodeName = 'OfflineNonzeroDistances'
    legacy_names = ('OfflineRecurrence',)
    map_compatible = False
    ui = {
        'title': 'Nonzero Distances',
        'description': 'Return the first event index, then the distances between consecutive nonzero events.',
        'category': 'features',
        'fields': [{'name': 'events', 'control': 'port', 'label': 'Events'}],
        'views': [{'kind': 'history', 'data': 'data', 'label': 'Event intervals'}],
    }

    def __init__(self, events=None, alias=None):
        super().__init__(self.nodeName, {'events': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
                                        'data': {'io': 'out', 'untimed': True}}, alias=alias)
        self.events = DataElement(self, 'events', np.zeros(1, dtype=bool) if events is None else events)
        self.data = DataElement(self, 'data', np.empty(0, dtype=np.intp))
        self.c_update()

    def c_update(self):
        events = np.asarray(self.events.value)
        if events.ndim != 1 or events.dtype.kind not in 'biuf' or not np.isfinite(events).all():
            raise ValueError('Connect a one-dimensional array of booleans or finite numbers')
        self.data.value = np.diff(np.flatnonzero(events), prepend=0)
