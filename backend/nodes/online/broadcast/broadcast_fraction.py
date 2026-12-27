from backend.components.elements.parameters import Parameter
import numpy as np

from backend.updatable.updatable import AudioUpdatable
from config import FREQ_BINS
from backend.components.elements import AnalysableElement
from backend.overrides.array_input_node import ArrayInputNode

class BroadcastFractionNode(ArrayInputNode, AudioUpdatable):
    """Select a movable contiguous slice along the first array axis.

    Inputs `input_data`, `input`, and `interval_input` define the source and
    position; configure `fraction` as the retained proportion (0 to 1).
    Output `data` preserves trailing dimensions. Each audio update clamps
    the normalized position to [0, 1]; interval endpoints must differ."""

    nodeName = "BroadcastFractionNode"
    ui = {
        "title": "Broadcast Fraction",
        "description": "Select a movable contiguous slice along the first array axis.",
        "category": "broadcast",
        "fields": [
            {"name": "input_data", "control": "port"},
            {"name": "fraction", "control": "slider"},
            {
                "name": "interval_input",
                "control": "interval",
                "label": "Input range",
                "min": -10000,
                "max": 10000,
            },
            {"name": "input", "control": "slider"},
        ],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
        self,
        input_data: np.ndarray | None = None,
        fraction: float = 1.,
        interval_input: tuple[int, int] = (0, 1),
        input: float = 1,
        alias: str | None = None,
        shape=None,
    ) -> None:
        terminals = {
            "input_data": {"io": "in"},
            "interval_input": {"io": "in"},
            "input": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)

        self.init_array_input('input_data', input_data, shape, (FREQ_BINS,))
        self.fraction = Parameter(self, 'fraction', fraction, minimum=0, maximum=1)
        self.interval_input = Parameter(self, 'interval_input', interval_input, kind='interval')
        self.input = Parameter(self, 'input', input, minimum=0, maximum=1)

        self.data = AnalysableElement(self, "data", np.zeros(self.output_shape()))

    def output_shape(self):
        size, *trailing = self.input_data.value.shape
        return (int(size * float(np.asarray(self.fraction.value).item())), *trailing)

    def parameters_changed(self, name):
        super().parameters_changed(name)
        if name == 'fraction':
            self.data.value = np.zeros(self.output_shape())

    def c_update(self):
        shape = self.output_shape()
        if self.data.value.shape != shape:
            self.data.value = np.zeros(shape)
        scale_position = np.clip(
            (self.input.value - self.interval_input.value[0]) / (self.interval_input.value[1] - self.interval_input.value[0]),
            0,
            1
        )

        start = int(((1 - self.fraction.value) * scale_position * self.input_data.value.shape[0]).item())
        self.data.value[:] = self.input_data.value[start:start + shape[0]]
