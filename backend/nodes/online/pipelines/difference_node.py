import numpy as np

from config import FREQ_BINS
from backend.components.elements.analysable_element import AnalysableElement
from backend.overrides.paired_array_node import PairedArrayNode
from backend.updatable.updatable import AudioUpdatable

class DifferenceNode(PairedArrayNode, AudioUpdatable):
    """Subtract broadcast-compatible arrays and clip the result to [0, 1]."""
    nodeName = 'Difference'
    ui = {
        "title": "Difference",
        "description": "Subtract broadcast-compatible arrays and clip the result to [0, 1].",
        "category": "transforms",
        "fields": [{"name": "a", "control": "port"}, {"name": "b", "control": "port"}],
        "views": [{"kind": "bars", "data": "diff", "label": "Diff", "open": True}],
    }

    def __init__(self, a=None, b=None, alias=None):
        super().__init__(self.nodeName, {'a': {'io': 'in'}, 'b': {'io': 'in'}, 'diff': {'io': 'out'}}, alias=alias)
        self.a, self.b = self.init_pair(('a', a), ('b', b), (FREQ_BINS,))
        self.diff = AnalysableElement(self, 'diff', np.zeros(self.pair_shape(self.a, self.b)))

    def c_update(self):
        shape = self.pair_shape(self.a, self.b)
        if self.diff.value.shape != shape:
            self.diff.value = np.zeros(shape)
        np.subtract(self.a.value, self.b.value, out=self.diff.value, dtype=self.diff.value.dtype)
        np.clip(self.diff.value, 0, 1, out=self.diff.value)
        return self.diff
