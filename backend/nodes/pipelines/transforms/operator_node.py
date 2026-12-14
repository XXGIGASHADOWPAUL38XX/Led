import re
from operator import add, mul, sub, truediv
import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.element import Element
from backend.components.elements.element_value import ElementValue
from backend.components.elements.node_selector.node_selector import NodeSelector
from backend.components.elements.parameters import Parameter, SequenceElement, DataElement
from backend.overrides.CNode import CNode
from backend.pipelines.pipeline import AudioPipeline
from .expression import FUNCTIONS, compile_expression

ARITHMETIC = {'+': add, '-': sub, '*': mul, '/': truediv}


def compile_operation(arguments, offset, variables):
    if not arguments:
        return lambda _values: 0
    if (len(arguments) == 3 and type(arguments[1]) is str and arguments[1] in ARITHMETIC
            and all(type(arguments[index]) is not str for index in (0, 2))):
        apply = ARITHMETIC[arguments[1]]
        first, second = f'__input_{offset}', f'__input_{offset + 2}'
        return lambda values: apply(values[first], values[second])
    expression = ' '.join(f'__input_{offset + index}' if type(argument) is not str else argument
                          for index, argument in enumerate(arguments))
    compiled = compile_expression(expression, variables)
    namespace = {'__builtins__': {}, **FUNCTIONS}
    return lambda values: eval(compiled, namespace, values)


def local_result(value):
    return value['result'] if type(value) is dict and set(value) == {'result'} else None


class OperatorPipelineNode(CNode, AudioPipeline):
    """Evaluate several numeric expressions over shared linked inputs.

    `arguments` defines the main `data` output. Additional `operations` are
    dictionaries with a unique output `name` and tokenized `arguments`.
    Tokens interleave expression fragments, constants, and source references.
    The UI exposes shared named inputs and one expression per output. Inputs
    retain `_out` passthroughs. Binary rows use direct arithmetic; saved expression
    fragments use the legacy compiler. Each row publishes its transformed result
    before the next row reads it.
    """

    nodeName = 'OperatorPipeline'
    ui = {
        "title": "Operator Pipeline",
        "description": "Combine numeric signals and constants into one or more outputs.",
        "category": "transforms",
        "fields": [
            {"name": "operations", "control": "managed", "hidden": True},
            {"name": "input_names", "control": "managed", "hidden": True},
            {"name": "arguments", "control": "expression", "addPort": "add_element", "item": "token"},
            {"name": "length", "hidden": True, "control": "slider", "rebuild": True},
        ],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": False}],
    }
    operations_string = ['(', '+', '-', '*', '**', '/', ')', '<', '<=', '==', '>=', '>', '&', '|']

    @classmethod
    def construct_for_graph(cls, parameters, prepare_output):
        return cls(**parameters, _prepare_output=prepare_output)

    def __init__(self, arguments=None, length=0, parent=None, alias=None, input_names=None, operations=None,
                 *, _prepare_output=None):
        arguments, operations = list(arguments or []), list(operations or [])
        groups = [arguments, *[operation['arguments'] for operation in operations]]
        all_arguments = [argument for group in groups for argument in group]
        terminals = {'data': {'io': 'out'}, 'add_element': {'io': 'in', 'variadic': True}}
        self.terminal_element_names = {}
        self.operation_element_names = [self.resolve_element_name(argument) for argument in all_arguments]
        ports = []
        for index, argument in enumerate(all_arguments):
            name = self.operation_element_names[index]
            first = isinstance(argument, Element) and name not in terminals
            ports.append(name if first else None)
            if first:
                terminals[name] = {'io': 'in'}
                terminals[f'{name}_out'] = {'io': 'out'}
                self.terminal_element_names[f'{name}_out'] = name
        super().__init__(self.nodeName, terminals, parent=parent, alias=alias)
        self.arguments = SequenceElement(self, 'arguments', arguments, register_in_node=False)
        self.arguments.input_ports = ports
        self.input_names = SequenceElement(self, 'input_names', list(input_names or []), register_in_node=False)
        self.operations = SequenceElement(self, 'operations', operations, register_in_node=False)
        self.length = Parameter(self, 'length', length, minimum=0, maximum=4096, integer=True)
        self.add_element = DataElement(self, 'add_element', None, register_in_node=False)
        self.programs, self.variables, self.operation_elements = {}, {}, []
        self.result_inputs = {}
        self.compiled = None
        names = ['data']
        for operation in operations:
            name = operation['name']
            if not re.fullmatch(r'[A-Za-z_]\w*', name) or name in names or name in vars(self) or any(name in vars(base) for base in type(self).__mro__):
                raise ValueError('Output names must be unique identifiers and cannot use reserved names')
            names.append(name)
            self.pending_terminals[name] = {'io': 'out'}
        self.operation_elements = self.define_operation_elements(all_arguments)
        self.variables = {f'__input_{index}': element for index, element in enumerate(self.operation_elements)
                          if element is not None and type(all_arguments[index]) is not str}
        offset = 0
        for name, group in zip(names, groups):
            references = {f'__input_{offset + index}': result
                          for index, argument in enumerate(group) if (result := local_result(argument)) is not None}
            if any(type(result) is not str or result not in self.programs for result in references.values()):
                raise ValueError(f'{name} may only use results from earlier operations')
            self.result_inputs[name] = references
            self.programs[name] = compile_operation(group, offset, self.variables.keys() | references.keys())
            offset += len(group)
            result = np.atleast_1d(self.evaluate_arguments(name)) if group else np.zeros(length if name == 'data' else 1)
            vars(self)[name] = AnalysableElement(self, name, ElementValue(result))
            if _prepare_output is not None:
                _prepare_output(self, name, vars(self)[name])
        self.compiled = self.programs['data']

    def argument_groups(self):
        return [self.arguments.value, *[operation['arguments'] for operation in self.operations]]

    @staticmethod
    def parameter_groups(parameters):
        return [parameters.setdefault('arguments', []), *[operation['arguments'] for operation in parameters.get('operations', [])]]

    def c_update(self):
        values = {name: element.value for name, element in self.variables.items()}
        for name, apply in self.programs.items():
            if name == 'data' and not self.arguments.value:
                continue
            values.update(self._result_values(name))
            result = np.atleast_1d(apply(values))
            output = vars(self)[name]
            if result.shape != output.value.shape or result.dtype != output.value.dtype:
                output.value = result
            else:
                output.value[:] = result
            if (transform := self.output_transforms.get(name)) is not None:
                transform.c_update()
        return self.data

    def evaluate_arguments(self, name='data'):
        return self.programs[name]({
            **{name: element.value for name, element in self.variables.items()}, **self._result_values(name),
        })

    def _result_values(self, name):
        return {key: self.stream_element(result).value for key, result in self.result_inputs[name].items()}

    def validate_parameters(self, changes):
        try:
            with np.errstate(all='ignore'):
                for name in self.programs:
                    self.evaluate_arguments(name)
        except (ValueError, TypeError, IndexError) as error:
            raise ValueError(f'Expression: {error}') from error

    def saveState(self):
        state = super().saveState()
        state['arguments'] = [
            {'__element_ref__': {'node_name': argument.node.name(), 'element_name': argument.name}}
            if isinstance(argument, Element) else CNode.serialize_state_value(argument)
            for argument in self.arguments]
        return state

    def resolve_element_name(self, argument):
        return f'{argument.node.name()}:{argument.name}'.lower() if isinstance(argument, Element) else str(argument)

    def disconnect_input(self, name, parameters):
        for group, saved in zip(self.argument_groups(), self.parameter_groups(parameters)):
            for index, argument in enumerate(group):
                if isinstance(argument, Element) and self.resolve_element_name(argument) == name:
                    saved[index] = np.zeros_like(argument.value)
        return (f'{name}_out',)

    def connect_input(self, name, source, parameters):
        if name == 'add_element':
            arguments = parameters.setdefault('arguments', [])
            if arguments:
                arguments.append('+')
            arguments.append(source)
        else:
            for group, saved in zip(self.argument_groups(), self.parameter_groups(parameters)):
                for index, argument in enumerate(group):
                    if isinstance(argument, Element) and self.resolve_element_name(argument) == name:
                        saved[index] = source
        node = next(node for node in self.get_nodes() if node.name() == source['nodeId'])
        new_name = self.resolve_element_name(node.stream_element(source['element']))
        return new_name, {} if name == 'add_element' else {f'{name}_out': f'{new_name}_out'}

    def configure_graph(self, graph, parameters):
        bindings = {}
        for group in self.parameter_groups(parameters):
            for source in group:
                if type(source) is dict and 'nodeId' in source:
                    node = next(node for node in self.get_nodes() if node.name() == source['nodeId'])
                    bindings[self.resolve_element_name(node.stream_element(source['element']))] = source
        incoming = {edge['target']['element']: edge for edge in graph['connections'] if edge['target']['nodeId'] == self.name()}
        removed_inputs = {name for name, options in self.pending_terminals.items() if options['io'] == 'in' and name != 'add_element'} - bindings.keys()
        removed_outputs = {f'{name}_out' for name in removed_inputs} | (self.programs.keys() - {'data', *[operation['name'] for operation in parameters.get('operations', [])]})
        if any(edge['source']['nodeId'] == self.name() and edge['source']['element'] in removed_outputs for edge in graph['connections']):
            raise ValueError('Disconnect the removed output first')
        graph['connections'] = [edge for edge in graph['connections'] if edge['target']['nodeId'] != self.name()]
        for name, source in bindings.items():
            graph['connections'].append({'id': incoming[name]['id'] if name in incoming else f'{self.name()}:{name}',
                                         'source': source, 'target': {'nodeId': self.name(), 'element': name}})

    def terminal_element_name(self, terminal_name):
        return self.terminal_element_names.get(terminal_name, terminal_name)

    def define_operation_elements(self, arguments):
        elements = []
        for name, argument in zip(self.operation_element_names, arguments):
            if local_result(argument) is not None:
                elements.append(None)
                continue
            if isinstance(argument, Element):
                element = NodeSelector(self, name, ElementValue(argument), selection_nodes=self.get_nodes)
            elif type(argument) is str:
                element = Parameter(self, name, argument, kind='text')
            else:
                element = DataElement(self, name, argument)
            vars(self)[name] = element
            elements.append(element)
        return elements
