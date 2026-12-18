import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement, SequenceElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class ClusteringNode(CNode, AudioUpdatable):
    """Display linked values on crossing horizontal/vertical axes.

    `inputs` is an ordered list of {source: Element or None, interval: [start,
    end]}. A source may provide a vector or a single-column array. Its
    interval applies to every value from that source. Each
    interval must have distinct finite endpoints; reversed ranges are allowed.
    `add_element` appends a source with interval [0, 1]. Output `data` has
    shape (value count, 2): raw value and normalized position clamped to [0, 1].
    The frontend draws one line and live dot per value, alternating orientations.
    """

    nodeName = 'Clustering'
    ui = {'title': 'Clustering',
     'description': 'Track vectors and scalar values on crossing grid lines. Each source has its own interval.',
     'category': 'visual',
     'fields': [{'name': 'inputs',
                 'control': 'clustering',
                 'label': 'Parameters',
                 'rebuild': True,
                 'addPort': 'add_element'}],
     'views': [{'kind': 'clustering', 'data': 'data', 'label': 'Clustering', 'open': True}]}
    source_shapes = ((0,), (0, 1))

    def __init__(self, inputs=None, alias=None):
        source_terminal = {'io': 'in', 'acceptsShapes': self.source_shapes}
        super().__init__(self.nodeName, {'add_element': {**source_terminal, 'variadic': True}, 'data': {'io': 'out'}}, alias=alias)
        self.inputs = SequenceElement(self, 'inputs', list(inputs or []), register_in_node=False)
        self.inputs.input_ports = [f'input_{i}' for i in range(len(self.inputs))]
        self.sources = []
        for name, item in zip(self.inputs.input_ports, self.inputs):
            element = DataElement(self, name, np.zeros(1) if item['source'] is None else item['source'])
            vars(self)[name] = element
            self.sources.append(element)
            self.pending_terminals[name] = source_terminal
        self.add_element = DataElement(self, 'add_element', None, register_in_node=False)
        self.data = AnalysableElement(self, 'data', np.zeros((0, 2)))
        self.validate_parameters({})
        self.c_update()

    def validate_parameters(self, changes):
        for source, item in zip(self.sources, self.inputs):
            values = self._vector(source.value)
            if values.dtype.kind not in 'biuf' or not np.isfinite(values).all():
                raise ValueError('Clustering sources must provide finite numeric values')
            interval = np.asarray(item['interval'])
            if interval.shape != (2,) or interval.dtype.kind not in 'iuf' or not np.isfinite(interval).all() or interval[0] == interval[1]:
                raise ValueError('Each interval requires distinct finite start and end values')

    @staticmethod
    def _vector(value):
        values = np.asarray(value)
        if not values.size or (values.ndim != 1 and (values.ndim != 2 or values.shape[1] != 1)):
            raise ValueError('Clustering sources must have shape (n,) or (n, 1)')
        return values.reshape(-1)

    def c_update(self):
        vectors = [self._vector(source.value) for source in self.sources]
        shape = (sum(values.size for values in vectors), 2)
        if self.data.value.shape != shape:
            self.data.value = np.zeros(shape)
        offset = 0
        for values, item in zip(vectors, self.inputs):
            rows = self.data.value[offset:offset + values.size]
            start, end = item['interval']
            rows[:, 0] = values
            rows[:, 1] = np.clip((values - start) / (end - start), 0, 1)
            offset += values.size

    def connect_input(self, name, source, parameters):
        inputs = parameters.setdefault('inputs', [])
        if name == 'add_element':
            name = f'input_{len(inputs)}'
            inputs.append({'source': source, 'interval': [0, 1]})
        else:
            inputs[int(name.removeprefix('input_'))]['source'] = source
        return name, {}

    def disconnect_input(self, name, parameters):
        parameters['inputs'][int(name.removeprefix('input_'))]['source'] = None
        return ()

    def configure_graph(self, graph, parameters):
        graph['connections'] = [edge for edge in graph['connections'] if edge['target']['nodeId'] != self.name()]
        for i, item in enumerate(parameters['inputs']):
            if item['source'] is not None:
                name = f'input_{i}'
                graph['connections'].append({'id': f'{self.name()}:{name}', 'source': item['source'],
                                             'target': {'nodeId': self.name(), 'element': name}})
