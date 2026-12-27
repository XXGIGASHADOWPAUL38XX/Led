from backend.components.elements.parameters import Parameter, DataElement
import numpy as np

from config import FREQ_BINS
from backend.pipelines.pipeline import VisualPipeline
from backend.rainbow.config import ROLL_SPEED

from backend.overrides.array_input_node import ArrayInputNode

class RollingNode(VisualPipeline, ArrayInputNode):
    """Rotate a color or data array cyclically along its first axis.

    Each visual update advances the rotation and applies it to the latest
    input. Output storage is independent from the source."""

    nodeName = "RollingNode"
    preserves_shape = True
    ui = {
        "title": "Rolling",
        "description": "Rotate a color or data array cyclically along its first axis.",
        "category": "visual",
        "fields": [{"name": "input_data", "control": "port"}, {"name": "roll_speed", "control": "slider"}],
        "views": [{"kind": "color", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
        self,
        input_data: np.ndarray | None = None,
        roll_speed: int | float = ROLL_SPEED,
        alias: str | None = None,
        shape=None,
    ) -> None:
        terminals = {
            "input_data": {"io": "in"},
            "data": {"io": "out"},
        }
        VisualPipeline.__init__(self)
        ArrayInputNode.__init__(self, node_name=self.nodeName, terminals=terminals, alias=alias)

        self.init_array_input('input_data', input_data, shape, (FREQ_BINS, 3))
        self.roll_speed = Parameter(self, 'roll_speed', roll_speed, minimum=-10, maximum=10)
        self.data = DataElement(self, 'data', self.input_data.value.copy())
        self.offset = 0

    def c_update(self):
        source = self.input_data.value
        if self.data.value.shape != source.shape or self.data.value.dtype != source.dtype:
            self.data.value = np.empty_like(source)
        self.offset = (self.offset + int(self.roll_speed.value)) % source.shape[0]
        self.data.value[:] = np.roll(source, self.offset, axis=0)
