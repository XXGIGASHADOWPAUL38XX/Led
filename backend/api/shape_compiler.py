"""Resolve declarative shape constraints before allocating the processing graph."""
from collections import defaultdict, deque

import numpy as np

from backend.components.elements.parameters import validate_shape
from backend.transforms.chain import SHAPE_PRESERVING, compile_step


def endpoint(port):
    return port['nodeId'], port['element']


class ShapeCompiler:
    def __init__(self, catalog, specs, connections, inputs):
        self.shapes = {}
        self.sizes = defaultdict(dict)
        self.rules = {}
        self.neighbors = defaultdict(list)
        self.port_rules = defaultdict(list)
        self.pending = deque()
        self.outputs = {}
        self.transforms = {
            (node_id, port): chain
            for node_id, spec in specs.items() for port, chain in spec.get('transforms', {}).items()
            if any(step['kind'] not in SHAPE_PRESERVING for step in chain)
        }
        self.broadcast_shapes = {
            (node_id, name): shape
            for node_id, spec in specs.items()
            for name, shape in catalog.classes[spec['type']].scalar_broadcast_shapes(spec['parameters']).items()
        }

        bound = defaultdict(set)
        wires = [(endpoint(edge['source']), endpoint(edge['target'])) for edge in connections]
        for node_id, spec in specs.items():
            for name, value in spec['parameters'].items():
                if type(value) is dict and set(value) == {'nodeId', 'element'} and value['nodeId'] in specs:
                    wires.append((endpoint(value), (node_id, name)))
        for source, target in wires:
            bound[target[0]].add(target[1])
            if target not in self.broadcast_shapes:
                self.neighbors[source].append(target)
                self.neighbors[target].append(source)
        for node_id, name in inputs:
            bound[node_id].add(name)
        self.bound = bound

        for node_id, spec in specs.items():
            prototype = catalog.by_type[spec['type']]
            parameters = spec['parameters']
            self.outputs[node_id] = (prototype.derived_output_shapes, parameters)
            self.rules[node_id] = prototype.shape_bindings(bound[node_id], parameters)
            for parameter, ports in self.rules[node_id].items():
                if parameter in bound[node_id]:
                    continue
                for port, pattern in ports.items():
                    if (node_id, port) not in self.transforms:
                        self.port_rules[node_id, port].append((parameter, pattern))
                    value = parameters.get(port)
                    if port not in bound[node_id] and prototype.pending_terminals.get(port, {}).get('io') == 'in' and type(value) in (list, tuple, np.ndarray):
                        self._set_shape((node_id, port), np.shape(value))
                value = parameters.get(parameter)
                if value is not None:
                    if any(pattern is None for pattern in ports.values()):
                        value = validate_shape(value, minimum=vars(prototype)[parameter].minimum)
                    elif type(value) not in (int, float) or not 1 <= value <= 65536 or value != int(value):
                        raise ValueError(f'{node_id}.{parameter} must be a positive integer')
                    self._set_size(node_id, parameter, value)
            for name, shape in prototype.required_input_shapes(parameters).items():
                if all(shape):
                    self._set_shape((node_id, name), shape)

        for key, element in inputs.items():
            if type(element.value) is np.ndarray or np.ndim(element.value):
                self._set_shape(key, np.shape(element.value))
        for node_id in specs:
            self._derive_outputs(node_id)
        self.propagate()

    def propagate(self):
        while self.pending:
            port = self.pending.popleft()
            shape = self.shapes[port]
            for neighbor in self.neighbors[port]:
                self._set_shape(neighbor, shape)
            for parameter, pattern in self.port_rules[port]:
                if pattern is None:
                    size = shape
                elif shape and (pattern is Ellipsis or shape[1:] == pattern):
                    size = shape[0]
                else:
                    raise ValueError(f'{port[0]}.{port[1]} cannot use shape {shape}; expected a leading size with trailing shape {pattern}')
                self._set_size(port[0], parameter, size)

    def _set_shape(self, port, shape):
        if port in self.shapes:
            expected = self.shapes[port]
            if expected != shape:
                raise ValueError(f'{port[0]}.{port[1]} is incompatible with its connection: conflicting shapes {expected} and {shape}')
        else:
            self.shapes[port] = shape
            self.pending.append(port)

    def _set_size(self, node_id, parameter, size):
        values = self.sizes[node_id]
        if parameter in values:
            if values[parameter] != size:
                raise ValueError(f'{node_id}.{parameter} has conflicting sizes {values[parameter]} and {size}')
            return
        values[parameter] = size
        for port, pattern in self.rules[node_id][parameter].items():
            if pattern is not Ellipsis:
                self._set_output((node_id, port), size if pattern is None else (int(size), *pattern))
        self._derive_outputs(node_id)

    def _derive_outputs(self, node_id):
        calculate, parameters = self.outputs[node_id]
        for port, shape in calculate(parameters, self.sizes[node_id]).items():
            self._set_output((node_id, port), shape)

    def _set_output(self, key, shape):
        for step in self.transforms.get(key, ()):
            shape, _ = compile_step(step, shape)
        self._set_shape(key, shape)

    def observe_output(self, node_id, port, shape):
        self._set_shape((node_id, port), shape)
        self.propagate()

    def inferred(self, node_id, parameters):
        return {name: size for name, size in self.sizes[node_id].items() if parameters.get(name) is None}

    def modes(self, node_id, parameters, fitted):
        return {name: ('manual' if parameters.get(name) is not None else
                       'auto' if name in fitted or self.bound[node_id].intersection(ports) else 'default')
                for name, ports in self.rules[node_id].items() if name not in self.bound[node_id]}

    def adaptive_outputs(self, node_id, modes):
        return {port for name, ports in self.rules[node_id].items()
                if modes.get(name) in {'auto', 'default'} for port in ports}
