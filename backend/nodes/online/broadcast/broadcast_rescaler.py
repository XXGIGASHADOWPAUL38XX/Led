from backend.components.elements.parameters import Parameter
import numpy as np

from backend.updatable.updatable import AudioUpdatable
from config import FREQ_BINS
from backend.components.elements import AnalysableElement
from backend.overrides.array_input_node import ArrayInputNode

class BroadcastRescalerNode(ArrayInputNode, AudioUpdatable):
    """Resize an array along its first axis by nearest lower-index sampling.

    Inputs `input_data` and positive `length` produce output `data` shaped
    (length, *input_data.shape[1:]) each audio update. Configure the output
    length at construction to match its allocated buffer."""

    nodeName = "BroadcastRescalerNode"
    ui = {
        "title": "Broadcast Rescaler",
        "description": "Resize an array along its first axis by nearest lower-index sampling.",
        "category": "broadcast",
        "fields": [{"name": "input_data", "control": "port"}, {"name": "length", "control": "slider", "rebuild": True}],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
        self,
        input_data: np.ndarray | None = None,
        length: int = FREQ_BINS,
        alias: str | None = None,
        shape=None,
    ) -> None:
        terminals = {
            "input_data": {"io": "in"},
            "length": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)

        self.init_array_input('input_data', input_data, shape, (FREQ_BINS,))
        self.length = Parameter(self, 'length', length, minimum=1, maximum=4096, integer=True)

        self.data = AnalysableElement(self, "data", np.zeros(self.output_shape()))

    def output_shape(self):
        return (int(np.asarray(self.length.value).item()), *self.input_data.value.shape[1:])

    def parameters_changed(self, name):
        super().parameters_changed(name)
        if name == 'length':
            self.data.value = np.zeros(self.output_shape())

    def c_update(self):
        shape = self.output_shape()
        if self.data.value.shape != shape:
            self.data.value = np.zeros(shape)
        length = shape[0]
        indexes = np.arange(length) * self.input_data.value.shape[0] // length
        self.data.value[:] = self.input_data.value[indexes]
