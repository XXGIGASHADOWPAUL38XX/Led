from backend.components.elements.parameters import Parameter, DataElement
import numpy as np

from backend.pipelines.pipeline import VisualPipeline

from backend.components.elements import AnalysableElement
from backend.components.elements.element import Element
from backend.components.elements.element_value import ElementValue
from backend.overrides.paired_array_node import PairedArrayNode

class BroadcastAdditionNode(VisualPipeline, PairedArrayNode):
    """Blend two arrays for mixing colors or visual signals.

    Inputs `input_data`, `secondary_data`, and `level` produce output `data`
    as input_data * (1 - level) + secondary_data * level each visual update.
    Shapes must broadcast; a per-position level expands over color channels."""

    nodeName = "BroadcastAddition"
    ui = {
        "title": "Broadcast Addition",
        "description": "Blend two arrays for mixing colors or visual signals.",
        "category": "broadcast",
        "fields": [
            {"name": "input_data", "control": "port"},
            {"name": "secondary_data", "control": "port"},
            {"name": "level", "control": "slider"},
        ],
        "views": [{"kind": "meter", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
        self,
        input_data: np.ndarray | None = None,
        secondary_data: np.ndarray | None = None,
        level: np.ndarray = np.array(1.0),
        alias: str | None = None,
    ) -> None:
        terminals = {
            "input_data": {"io": "in"},
            "secondary_data": {"io": "in"},
            "level": {"io": "in", "adaptiveShape": True},
            "data": {"io": "out"},
        }
        VisualPipeline.__init__(self)
        PairedArrayNode.__init__(self, node_name=self.nodeName, terminals=terminals, alias=alias)

        self.input_data, self.secondary_data = self.init_pair(
            ('input_data', input_data), ('secondary_data', secondary_data), (1,))
        level_value = level.value if isinstance(level, Element) else level
        if np.asarray(level_value).size > 1:
            self.level = DataElement(self, 'level', ElementValue(level))
        else:
            self.level = Parameter(self, 'level', level, minimum=0, maximum=1)
        shape, _ = self._layout()
        self.data = AnalysableElement(self, "data", np.zeros(shape, dtype=np.asarray(self.input_data.value).dtype))

    def _layout(self):
        shape = self.pair_shape(self.input_data, self.secondary_data)
        level = np.asarray(self.level.value)
        if 0 < level.ndim < len(shape) and all(size in (1, target) for size, target in zip(level.shape, shape)):
            level = level.reshape((*level.shape, *([1] * (len(shape) - level.ndim))))
        return np.broadcast_shapes(shape, level.shape), level

    def c_update(self):
        _, level = self._layout()
        data = np.asarray(self.input_data.value) * (1 - level) + np.asarray(self.secondary_data.value) * level
        if self.data.value.shape != data.shape:
            self.data.value = np.zeros_like(data)
        self.data.value[:] = data
