import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement, Parameter, SequenceElement, validate_shape
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class StackGroup:
    """A compiled stacking operation with a reusable output buffer."""

    def __init__(self, inputs, axis, broadcast, bind, path=(), *, shape_limit=None):
        if type(inputs) is not list or len(inputs) > 64 or len(path) >= 16:
            raise ValueError('Stack supports up to 64 inputs per group and 16 levels')
        if path and not inputs:
            raise ValueError('Add an input to each Stack group')
        self.groups = []
        self.sources = []
        self.shape_limit = shape_limit
        for index, source in enumerate(inputs):
            child_path = (*path, index)
            if type(source) is dict:
                group = StackGroup(source.get('inputs'), source.get('axis', 0), source.get('broadcast', False),
                                   bind, child_path, shape_limit=shape_limit)
                self.groups.append(group)
                self.sources.append(group)
            else:
                self.sources.append(bind(child_path, source))

        arrays = [np.asarray(source.value) for source in self.sources if source.value is not None]
        if any(array.dtype.kind not in 'biuf' for array in arrays):
            raise ValueError('Stack inputs must be numeric')
        if type(broadcast) is not bool:
            raise ValueError('Stack broadcasting requires a boolean')
        self.broadcast = broadcast
        shapes = [array.shape for array in arrays]
        if not broadcast and len(set(shapes)) > 1:
            raise ValueError('Stack inputs must have matching shapes. Enable broadcasting for compatible shapes.')
        self.input_shape = np.broadcast_shapes(*shapes)
        rank = len(self.input_shape) + 1
        self.bounds = (-rank, rank - 1) if arrays else (-16, 15)
        if type(axis) not in (int, float) or not self.bounds[0] <= axis <= self.bounds[1] or axis != int(axis):
            raise ValueError(f'Stack axis must be an integer from {self.bounds[0]} to {self.bounds[1]}')
        self.requested_axis = int(axis)
        self.axis = self.requested_axis % rank
        dtype = np.result_type(*arrays) if arrays else float
        shape = (1,)
        if inputs:
            shape = self.output_shape(self.input_shape, self.axis, len(inputs), dtype)
        for source in self.sources:
            if source.value is None:
                source.value = np.zeros(self.input_shape, dtype=dtype)
        self.value = np.zeros(shape, dtype=dtype)

    def output_shape(self, input_shape, axis, count, dtype):
        shape = (*input_shape[:axis], count, *input_shape[axis:])
        if self.shape_limit is None:
            return validate_shape(shape)
        return validate_shape(shape, max_elements=self.shape_limit // np.dtype(dtype).itemsize)

    def update(self):
        if not self.sources:
            return
        for group in self.groups:
            group.update()
        arrays = [np.asarray(source.value) for source in self.sources]
        shapes = [array.shape for array in arrays]
        if not self.broadcast and len(set(shapes)) > 1:
            raise ValueError('Stack inputs must have matching shapes. Enable broadcasting for compatible shapes.')
        input_shape = np.broadcast_shapes(*shapes) if self.broadcast else shapes[0]
        dtype = np.result_type(*arrays)
        if input_shape != self.input_shape or dtype != self.value.dtype:
            rank = len(input_shape) + 1
            if not -rank <= self.requested_axis < rank:
                raise ValueError(f'Stack axis must be an integer from {-rank} to {rank - 1}')
            axis = self.requested_axis % rank
            shape = self.output_shape(input_shape, axis, len(arrays), dtype)
            self.value = np.empty(shape, dtype=dtype)
            self.input_shape, self.axis = input_shape, axis
        if self.broadcast:
            arrays = [np.broadcast_to(array, self.input_shape) for array in arrays]
        np.stack(arrays, axis=self.axis, out=self.value)


class StackNode(CNode, AudioUpdatable):
    """Stack an ordered tree of inputs along each group's chosen axis."""

    nodeName = 'Stack'
    shape_limit = None
    ui = {
        'title': 'Stack',
        'description': 'Stack inputs along a new axis. Nest groups to stack along multiple axes.',
        'category': 'transforms',
        'fields': [
            {'name': 'inputs', 'control': 'stack', 'label': 'Inputs', 'rebuild': True,
             'addPort': 'add_element', 'portsPrefix': 'input_'},
            {'name': 'axis', 'control': 'slider', 'label': 'New axis', 'step': 1, 'rebuild': True},
            {'name': 'broadcast', 'control': 'switch', 'label': 'Broadcast inputs', 'rebuild': True},
        ],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Stacked data'}],
    }

    def __init__(self, inputs=None, axis=0, broadcast=False, alias=None):
        super().__init__(self.nodeName, {'add_element': {'io': 'in', 'variadic': True}, 'data': {'io': 'out'}}, alias=alias)
        inputs = [] if inputs is None else inputs
        self.inputs = SequenceElement(self, 'inputs', inputs, register_in_node=False)
        self.inputs.input_ports = []
        self.add_element = DataElement(self, 'add_element', None, register_in_node=False)
        self.group = StackGroup(inputs, axis, broadcast, self._bind_input, shape_limit=self.shape_limit)
        low, high = self.group.bounds
        self.axis = Parameter(self, 'axis', axis, minimum=low, maximum=high, integer=True)
        self.broadcast = Parameter(self, 'broadcast', broadcast, kind='boolean')
        self.data = AnalysableElement(self, 'data', self.group.value)
        self.c_update()

    @staticmethod
    def _input_name(path):
        return 'input_' + '_'.join(map(str, path))

    def _bind_input(self, path, source):
        name = self._input_name(path)
        if len(self.inputs.input_ports) >= 64:
            raise ValueError('Stack supports at most 64 input terminals')
        self.inputs.input_ports.append(name)
        element = DataElement(self, name, source)
        vars(self)[name] = element
        self.pending_terminals[name] = {'io': 'in', 'adaptiveShape': True}
        return element

    def validate_parameters(self, changes):
        if changes:
            raise ValueError('Configure Stack to edit its inputs or axis')

    def c_update(self):
        buffer = self.group.value
        self.group.update()
        if self.group.value is buffer:
            self.data.valueChanged.emit(self.data.value)
        else:
            self.data.value = self.group.value

    def connect_input(self, name, source, parameters):
        inputs = parameters.setdefault('inputs', [])
        if name == 'add_element':
            name = self._input_name((len(inputs),))
            inputs.append(source)
        else:
            self._replace_input(name, inputs, source)
        return name, {}

    def disconnect_input(self, name, parameters):
        self._replace_input(name, parameters['inputs'], np.zeros_like(self.stream_element(name).value))
        return ()

    @staticmethod
    def _replace_input(name, inputs, source):
        *groups, index = map(int, name.removeprefix('input_').split('_'))
        for group in groups:
            inputs = inputs[group]['inputs']
        inputs[index] = source

    @classmethod
    def _references(cls, inputs, path=()):
        if type(inputs) is not list or len(inputs) > 64 or len(path) >= 16:
            raise ValueError('Stack supports up to 64 inputs per group and 16 levels')
        for index, source in enumerate(inputs):
            child = (*path, index)
            if type(source) is dict:
                if set(source) == {'nodeId', 'element'}:
                    yield cls._input_name(child), source
                else:
                    yield from cls._references(source.get('inputs'), child)

    @classmethod
    def migrate_graph(cls, node, graph):
        node_id = node['id']
        parameters = node.get('parameters', {})
        incoming = {edge['target']['element']: edge for edge in graph['connections']
                    if edge['target']['nodeId'] == node_id}
        graph['connections'] = [edge for edge in graph['connections'] if edge['target']['nodeId'] != node_id]
        for name, source in cls._references(parameters.get('inputs') or []):
            graph['connections'].append({'id': incoming[name]['id'] if name in incoming else f'{node_id}:{name}',
                                         'source': source, 'target': {'nodeId': node_id, 'element': name}})
