from backend.components.elements.parameters import ArrayElement
import numpy as np

from backend.updatable.updatable import AudioUpdatable
from config import FREQ_BINS
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.overrides.array_input_node import ArrayInputNode


class BroadcastIndexesNode(ArrayInputNode, AudioUpdatable):
    """Sample an array's first axis using normalized positions.

    Input `input_data` can be a vector or rows such as (180, 3) RGB colors.
    `indexes` in [0, 1] select rows; output `data` has shape
    indexes.shape + input_data.shape[1:]. Input shape is inferred from
    the wire unless explicitly set. Indexes are clamped.
    """

    nodeName = 'BroadcastIndexesNode'
    ui = {
        "title": "Broadcast Indexes",
        "description": "Sample rows using normalized indexes, preserving RGB and other trailing dimensions.",
        "category": "broadcast",
        "fields": [
            {"name": "input_data", "control": "port"},
            {"name": "shape", "control": "shape", "label": "Input shape", "rebuild": True},
            {"name": "indexes", "control": "array"},
        ],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(self, input_data=None, indexes: np.ndarray = np.zeros(FREQ_BINS),
                 alias: str | None = None, shape=None):
        super().__init__(self.nodeName, {'input_data': {'io': 'in'}, 'indexes': {'io': 'in'}, 'data': {'io': 'out'}}, alias=alias)
        self.init_array_input('input_data', input_data, shape, (FREQ_BINS,))
        self.indexes = ArrayElement(self, 'indexes', ElementValue(indexes), min_value=0, max_value=1)
        self.data = AnalysableElement(self, 'data', np.zeros(self.output_shape()))
        self.current_indexes = np.empty(self.indexes.value.shape, dtype=np.intp)

    def parameters_changed(self, name):
        super().parameters_changed(name)
        if name == 'indexes':
            self._resize_data()

    def output_shape(self):
        return self.indexes.value.shape + self.input_data.value.shape[1:]

    def _resize_data(self):
        shape = self.output_shape()
        if self.data.value.shape != shape:
            self.data.value = np.zeros(shape)
        if self.current_indexes.shape != self.indexes.value.shape:
            self.current_indexes = np.empty(self.indexes.value.shape, dtype=np.intp)

    def c_update(self):
        self._resize_data()
        size = self.input_data.value.shape[0]
        np.multiply(self.indexes.value, size, out=self.current_indexes, casting='unsafe')
        np.clip(self.current_indexes, 0, size - 1, out=self.current_indexes)
        self.data.value[...] = self.input_data.value[self.current_indexes]
