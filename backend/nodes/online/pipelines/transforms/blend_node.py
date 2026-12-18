from enum import Enum

import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement, Parameter, SequenceElement, validate_shape
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class BlendMode(Enum):
    Mix = 'Mix'
    Weighted = 'Weighted'


class BlendNode(CNode, AudioUpdatable):
    """Crossfade normalized signals or compute a weighted average of numeric inputs."""

    nodeName = 'Blend'
    ui = {'title': 'Blend',
     'description': 'Crossfade A and B with a live Mix value, or combine several weighted inputs.',
     'category': 'transforms',
     'fields': [{'name': 'mode', 'control': 'select', 'label': 'Mode', 'rebuild': True},
                {'name': 'a', 'control': 'port', 'label': 'A'},
                {'name': 'b', 'control': 'port', 'label': 'B'},
                {'name': 'mix', 'control': 'slider', 'label': 'Mix', 'rebuild': True},
                {'name': 'output_range', 'control': 'interval', 'label': 'Output range', 'ordered': False, 'rebuild': True},
                {'name': 'inputs',
                 'control': 'blend',
                 'label': 'Inputs',
                 'rebuild': True,
                 'addPort': 'add_element'}],
     'views': [{'kind': 'bars', 'data': 'data', 'label': 'Blend', 'open': True}]}

    def __init__(self, inputs=None, alias=None, mode=None, a=None, b=None, mix=0.5, output_range=None):
        selected = self._mode(mode, inputs)
        super().__init__(self.nodeName, {'data': {'io': 'out'}, 'add_element': {'io': 'in', 'variadic': True}}, alias=alias)
        self.mode = Parameter(self, 'mode', selected, kind='enum')
        self.add_element = DataElement(self, 'add_element', None, register_in_node=False)
        if selected is BlendMode.Mix:
            self._init_mix(a, b, mix, output_range)
        else:
            self._init_weighted(inputs)
        self.c_update()

    @staticmethod
    def _mode(mode, inputs):
        if mode is not None:
            return BlendMode(mode)
        return BlendMode.Mix if inputs is None else BlendMode.Weighted

    def _init_mix(self, a, b, mix, output_range):
        self.a = self._signal('a', a, 0)
        self.b = self._signal('b', b, 0)
        self.pending_terminals['mix'] = {'io': 'in', 'acceptsShapes': [[], [1]]}
        self.mix = Parameter(self, 'mix', mix, minimum=0, maximum=1)
        if self.mix._value_source is not None:
            self.mix.minimum = self.mix.maximum = None
        self.output_range = Parameter(self, 'output_range', output_range, kind='interval', optional=True)
        valid, error = self.output_range.check_value(output_range)
        if not valid:
            raise ValueError(error)
        self.sources = [self.a, self.b]
        self.validate_parameters({})
        self.data = AnalysableElement(self, 'data', np.zeros(self.output_shape()))

    def _signal(self, name, source, default):
        self.pending_terminals[name] = {'io': 'in', 'adaptiveShape': True}
        return DataElement(self, name, np.asarray(default) if source is None else source)

    def _init_weighted(self, inputs):
        self.inputs = SequenceElement(self, 'inputs', list(inputs or []), register_in_node=False)
        self.inputs.input_ports = [f'input_{i}' for i in range(len(self.inputs))]
        self.sources = []
        for name, item in zip(self.inputs.input_ports, self.inputs):
            source = DataElement(self, name, np.zeros(1) if item['source'] is None else item['source'])
            vars(self)[name] = source
            self.sources.append(source)
            self.pending_terminals[name] = {'io': 'in'}
        self.weights = np.asarray([item['weight'] for item in self.inputs], dtype=float)
        self.validate_parameters({})
        total = self.weights.sum()
        self.weights = self.weights / total if total else np.zeros_like(self.weights)
        self.data = AnalysableElement(self, 'data', np.zeros(self.output_shape()))

    def output_shape(self):
        shape = np.broadcast_shapes(*(np.shape(source.value) for source in self.sources))
        return validate_shape(shape or (1,))

    def validate_parameters(self, changes):
        if 'mode' in changes:
            raise ValueError('Configure Blend to change its mode')
        if self.mode.value is BlendMode.Mix:
            value = np.asarray(self.mix.value)
            if value.shape not in ((), (1,)) or value.dtype.kind not in 'biuf':
                raise ValueError('Blend Mix requires a single numeric value')
        elif self.weights.shape != (len(self.sources),) or not np.isfinite(self.weights).all() or np.any(self.weights < 0) or not np.isfinite(self.weights.sum()):
            raise ValueError('Blend weights must be finite nonnegative numbers with a finite sum')
        for source in self.sources:
            if np.asarray(source.value).dtype.kind not in 'biuf':
                raise ValueError('Blend inputs must be numeric values or arrays')
        self.output_shape()

    def c_update(self):
        if self.mode.value is BlendMode.Mix:
            self._crossfade()
            return
        self.data.value[...] = 0
        for source, weight in zip(self.sources, self.weights):
            if weight:
                self.data.value[...] += np.asarray(source.value) * weight

    def _crossfade(self):
        output = np.asarray(self.data.value)
        weight = float(np.asarray(self.mix.value).item())
        weight = min(1., max(0., weight)) if np.isfinite(weight) else 0.
        np.subtract(self.b.value, self.a.value, dtype=output.dtype, out=output)
        output *= weight
        output += self.a.value
        np.clip(output, 0, 1, out=output)
        if self.output_range.value is not None:
            low, high = self.output_range.value
            output *= high - low
            output += low
        self.data.valueChanged.emit(self.data.value)

    def connect_input(self, name, source, parameters):
        if name in {'a', 'b', 'mix'}:
            return super().connect_input(name, source, parameters)
        inputs = parameters.setdefault('inputs', [])
        if name == 'add_element':
            if parameters.get('mode') == BlendMode.Mix.value:
                raise ValueError('Switch Blend to Weighted mode to add variable inputs')
            name = f'input_{len(inputs)}'
            inputs.append({'source': source, 'weight': 1})
        else:
            inputs[int(name.removeprefix('input_'))]['source'] = source
        return name, {}

    def disconnect_input(self, name, parameters):
        if not name.startswith('input_'):
            return super().disconnect_input(name, parameters)
        parameters['inputs'][int(name.removeprefix('input_'))]['source'] = None
        return ()

    def configure_graph(self, graph, parameters):
        current = self.mode.value
        selected = self._mode(parameters.get('mode'), parameters.get('inputs'))
        incoming = [edge for edge in graph['connections'] if edge['target']['nodeId'] == self.name()]
        if current is not selected and incoming:
            raise ValueError('Disconnect Blend inputs before changing mode')
        if selected is not BlendMode.Weighted:
            return
        graph['connections'] = [edge for edge in graph['connections']
                                if edge['target']['nodeId'] != self.name() or not edge['target']['element'].startswith('input_')]
        for index, item in enumerate(parameters.get('inputs') or []):
            source = item['source']
            if type(source) is dict and 'nodeId' in source:
                name = f'input_{index}'
                graph['connections'].append({'id': f'{self.name()}:{name}', 'source': source,
                                             'target': {'nodeId': self.name(), 'element': name}})
