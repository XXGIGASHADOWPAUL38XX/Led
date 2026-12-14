from backend.components.elements.parameters import DataElement
from backend.overrides.array_input_node import ArrayInputNode


class LastAxisSplitNode(ArrayInputNode):
    """Expose each index of the last axis as a live view of the input."""

    nodeName = 'LastAxisSplit'
    output_limit = 29
    ui = {
        'title': 'Last Axis Split',
        'description': 'Split the last axis into separate outputs. For example, (10, 12) gives 12 outputs of shape (10,).',
        'category': 'transforms',
        'fields': [
            {'name': 'input_data', 'control': 'port'},
            {'name': 'shape', 'control': 'shape', 'label': 'Input shape', 'rebuild': True},
        ],
        'views': [],
    }

    def __init__(self, input_data=None, shape=None, alias=None):
        super().__init__(self.nodeName, {'input_data': {'io': 'in'}}, alias=alias)
        self.init_array_input('input_data', input_data, shape, (1,))
        self.outputs = []
        count = self.shape.value[-1]
        if count > self.output_limit:
            return
        for index in range(count):
            name = f'output_{index + 1}'
            output = DataElement(self, name, self._slice(self.input_data.value, index))
            vars(self)[name] = output
            self.pending_terminals[name] = {'io': 'out'}
            self.outputs.append(output)
        self.input_data.valueChanged.connect(self._publish_outputs)

    def _slice(self, value, index):
        return value[..., index:index + 1].reshape(self.shape.value[:-1] or (1,))

    def _publish_outputs(self, value):
        for index, output in enumerate(self.outputs):
            output.value = self._slice(value, index)

    def validate_parameters(self, changes):
        if 'shape' in changes:
            raise ValueError('Configure Last Axis Split to edit its input shape')
        super().validate_parameters(changes)

    def configuration_warning(self):
        count = self.shape.value[-1]
        if count > self.output_limit:
            return f'{count} outputs hidden. The last axis must have {self.output_limit} or fewer values.'

    def close(self):
        if self.outputs:
            self.input_data.valueChanged.disconnect(self._publish_outputs)
        super().close()
