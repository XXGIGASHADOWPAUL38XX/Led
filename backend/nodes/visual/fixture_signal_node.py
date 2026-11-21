"""Fixed-shape signals consumed by room fixture renderers."""
import numpy as np

from backend.components.elements.element_value import ElementValue
from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode


class FixtureSignalNode(CNode):
    workspace_side = 'right'
    room_only = True

    def __init__(self, alias):
        super().__init__(self.nodeName, {name: {'io': 'in'} for name in self.input_shapes}, alias=alias)

    def signal(self, name, source, default):
        value = np.array(default, dtype=float) if source is None else source
        return DataElement(self, name, ElementValue(value))

    def validate_parameters(self, changes):
        for name, shape in self.input_shapes.items():
            value = np.asarray(changes.get(name, self.stream_element(name).value))
            if value.shape != shape or value.dtype.kind not in 'biuf':
                raise ValueError(f'{name} requires a numeric array of shape {shape}')
