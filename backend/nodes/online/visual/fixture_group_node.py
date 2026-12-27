"""Room-owned matrix inputs with a live view of each member's column."""
import numpy as np

from backend.components.elements.element_value import ElementValue
from backend.components.elements.parameters import DataElement, validate_shape
from backend.overrides.CNode import CNode
from backend.nodes.online.motion.fixture_positions import FixturePositionOutputs


GROUP_MEMBER_LIMIT = 64


class FixtureGroupNode(FixturePositionOutputs, CNode):
    nodeName = 'FixtureGroup'
    room_only = True
    workspace_side = 'right'
    ui = {
        'title': 'Fixture group',
        'description': 'Drive ordered fixtures together. The last array axis selects the fixture.',
        'category': 'visual',
        'fields': [],
        'views': [],
    }

    def __init__(self, members=(), shapes=None, alias=None, positions=None):
        shapes = shapes or {}
        count = len(members)
        if (count or shapes) and not (2 <= count <= GROUP_MEMBER_LIMIT and shapes):
            raise ValueError('A fixture group requires 2–64 fixtures and a shared signal layout')
        self.input_shapes = {name: validate_shape([*shape, count]) for name, shape in shapes.items()}
        super().__init__(self.nodeName, {name: {'io': 'in'} for name in self.input_shapes}, alias=alias)
        self.members = DataElement(self, 'members', tuple(members))
        self.shapes = DataElement(self, 'shapes', shapes)
        self.signals = {}
        for name, shape in self.input_shapes.items():
            source = self.signals[name] = DataElement(self, name, np.zeros(shape))
            empty = np.zeros(shape[:-1])
            for index in range(count):
                port = self.column_port(name, index)
                reference = ElementValue(empty)
                self.signals[port] = DataElement(self, port, reference)
                reference.value = self.column_reader(source, shape, index, empty)
                self.pending_terminals[port] = {'io': 'out', 'internal': True}
        self.add_position_output(positions)

    @classmethod
    def required_input_shapes(cls, parameters):
        return {name: validate_shape([*shape, len(parameters['members'])])
                for name, shape in (parameters.get('shapes') or {}).items()}

    @classmethod
    def scalar_broadcast_shapes(cls, parameters):
        return {name: shape for name, shape in cls.required_input_shapes(parameters).items() if shape[:-1] == (1,)}

    @staticmethod
    def column_port(signal, index):
        return f'@fixture-group/{index}/{signal}'

    @staticmethod
    def column_reader(source, shape, index, empty):
        def read():
            data = source.value
            return np.asarray(data)[..., index] if np.shape(data) == shape else empty
        return read

    def stream_element(self, name):
        return self.signals.get(name) if name in self.signals else super().stream_element(name)
