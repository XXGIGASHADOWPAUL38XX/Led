from backend.components.elements.parameters import Parameter, DataElement, SequenceElement, validate_shape
import numpy as np
from config import FREQ_BINS

from backend.updatable.updatable import AudioUpdatable
from backend.components.elements import AnalysableElement
from backend.overrides.array_input_node import ArrayInputNode
from backend.overrides.CNode import CNode
from backend.transforms.history import HistoryWindow


class WindowNode(ArrayInputNode, AudioUpdatable):
    """Keep recent array frames for temporal aggregation.

    `shape` follows the connected input unless pinned; `data` has shape
    (length, *shape), oldest to newest.
    Configure positive history `length`, initial `init_value`, and frame
    delay `offset`. Optional `frame_id` appends each source frame only once.
    Omitted shape preserves legacy constructor references and embedded windows.
    """

    nodeName = 'Window'
    minimum_dimension = 0
    ui = {
        "title": "Window",
        "description": "Keep recent array frames with an editable input shape for temporal aggregation.",
        "category": "window",
        "fields": [
            {"name": "input_data", "control": "port"},
            {"name": "frame_id", "control": "port", "label": "Frame ID"},
            {"name": "shape", "control": "shape", "label": "Input shape", "rebuild": True},
            {"name": "length", "control": "slider", "scale": "logarithmic", "rebuild": True},
            {"name": "init_value", "control": "slider"},
            {"name": "offset", "control": "slider"},
        ],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }
    input_shapes = {'frame_id': (1,)}

    def __init__(self, input_data=None, length=1, init_value=0.0, offset=0,
                 alias: str | None = None, parent: CNode | None = None, shape=None, frame_id=None):
        super().__init__(self.nodeName, {'input_data': {'io': 'in'}, 'frame_id': {'io': 'in'}, 'data': {'io': 'out'}},
                         alias=alias, parent=parent)
        self.init_array_input('input_data', input_data, shape, (FREQ_BINS,))
        self.frame_id = DataElement(self, 'frame_id', frame_id)
        self._last_frame = None
        self.length = Parameter(self, 'length', length, minimum=1, maximum=1000, integer=True)
        self.offset = Parameter(self, 'offset', offset, minimum=0, maximum=1000, integer=True)
        self.init_value = Parameter(self, 'init_value', init_value, minimum=-100, maximum=100)
        self._offset_buffer = []
        self.window_fcts = SequenceElement(self, 'window_fcts', [])
        self.validate_parameters({})
        self.history = self._new_history()
        self.data = AnalysableElement(self, 'data', self.history.value)
        self.length.valueChanged.connect(self.on_length_change)

    @classmethod
    def derived_output_shapes(cls, parameters, sizes):
        length = parameters.get('length', 1)
        if 'shape' not in sizes or type(length) not in (int, float):
            return {}
        return {'data': (int(length), *sizes['shape'])}

    def validate_parameters(self, changes):
        shape = super().validate_parameters(changes)
        length = int(changes.get('length', self.length.value))
        HistoryWindow.validate_memory(shape, length, 0)

    def _new_history(self):
        return HistoryWindow(self.shape.value, int(self.length.value), self.init_value.value)

    def on_length_change(self, *_args):
        self._offset_buffer.clear()
        self._last_frame = None
        self.history = self._new_history()
        self.data.value = self.history.value

    def parameters_changed(self, name):
        if name == 'shape':
            if self._placeholder and self.input_data._value_source is None:
                self.input_data.value = np.zeros(validate_shape(self.shape.value, minimum=self.minimum_dimension))
            self.on_length_change()
        elif name == 'offset':
            self._offset_buffer.clear()
        elif name == 'frame_id':
            self._last_frame = None

    def c_update(self):
        if self.frame_id.value is not None:
            frame = int(np.asarray(self.frame_id.value).item())
            if frame == self._last_frame:
                return
            self._last_frame = frame
        data = self.input_data.value
        offset = int(self.offset.value)
        if offset:
            self._offset_buffer.append(np.array(data))
            data = self._offset_buffer.pop(0) if len(self._offset_buffer) > offset else np.zeros_like(data)
        self.data.value = self.history.append(data)
        for window_fct in self.window_fcts.value:
            window_fct.aggregate(self.data.value)
