"""One room-managed node for all imported hardware fixture modes."""
from backend.components.elements.parameters import DataElement
from backend.fixtures.profile import Control
from backend.nodes.online.motion.fixture_positions import FixturePositionOutputs

from .fixture_signal_node import FixtureSignalNode


class FixtureNode(FixturePositionOutputs, FixtureSignalNode):
    nodeName = 'Fixture'
    fixture_kind = 'gdtf'
    ui = {
        'title': 'Fixture',
        'description': 'Controls from the room fixture’s selected GDTF mode.',
        'category': 'visual',
        'fields': [],
        'views': [],
    }

    def __init__(self, controls=(), positions=None, alias=None, **inputs):
        controls = [Control.model_validate(control) for control in controls]
        self.input_shapes = {control.id: (len(control.default),) for control in controls}
        super().__init__(alias)
        self.controls = DataElement(self, 'controls', [control.model_dump() for control in controls], editable=False)
        self.signals = {}
        for control in controls:
            self.signals[control.id] = self.signal(control.id, inputs.pop(control.id, None), control.default)
            self.pending_terminals[control.id]['label'] = control.label
        if inputs:
            raise ValueError(f'Unknown fixture controls: {", ".join(sorted(inputs))}')
        self.add_position_output(positions)

    @classmethod
    def required_input_shapes(cls, parameters):
        return {control['id']: (len(control['default']),) for control in parameters.get('controls', ())}

    def stream_element(self, name):
        return self.signals[name] if name in self.signals else super().stream_element(name)
