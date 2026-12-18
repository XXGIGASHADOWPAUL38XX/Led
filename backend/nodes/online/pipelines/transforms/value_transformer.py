from backend.components.elements.parameters import Parameter, DataElement
import numpy as np

from backend.pipelines.pipeline import AudioPipeline
from backend.overrides.array_input_node import ArrayInputNode
from backend.nodes.shared.array_ops import remap_ranges

class ValueTransformerPipelineNode(ArrayInputNode, AudioPipeline):
    """Map numeric arrays between intervals while preserving their shape.

    Input `input_value` produces output `output_value` each audio update.
    Configure `input_value_interval` and `output_value_interval` in either direction;
    linear interpolation clamps out-of-range inputs to endpoint outputs. Optional
    bounds override the corresponding input endpoints and broadcast to the input shape.
    An equal pair of live bounds maps to the first output endpoint.
    `shape` is editable and adopts the source shape on connection. Connected
    data must match that shape. Scalars become one-element arrays; vectors,
    RGB arrays, and higher dimensions retain their full shape."""

    nodeName = "ValueTransformer"
    preserves_shape = True
    ui = {'title': 'Value Transformer',
     'description': 'Map values between ranges. Wire Min or Max to override the corresponding input endpoint.',
     'category': 'transforms',
     'fields': [{'name': 'shape', 'control': 'shape', 'label': 'Input shape', 'rebuild': True},
                {'name': 'input_value', 'control': 'port'},
                {'name': 'input_min', 'control': 'port', 'label': 'Min'},
                {'name': 'input_max', 'control': 'port', 'label': 'Max'},
                {'name': 'input_value_interval',
                 'control': 'interval',
                 'ordered': False,
                 'label': 'Input range',
                 'min': -10000,
                 'max': 10000},
                {'name': 'output_value_interval',
                 'control': 'interval',
                 'ordered': False,
                 'label': 'Output range',
                 'min': -10000,
                 'max': 10000}],
     'views': [{'kind': 'meter', 'data': 'output_value', 'label': 'Output value', 'open': False}]}

    def __init__(
            self,
            input_value: np.ndarray | None = None,
            output_value_interval: tuple[int | float, int | float] = (0, 1),
            input_value_interval: tuple[int | float, int | float] = (0, 1),
            alias: str | None = None,
            shape=None,
            input_min=None,
            input_max=None,
    ) -> None:
        terminals = {
            "input_value": {"io": "in"},
            "input_min": {"io": "in", "adaptiveShape": True},
            "input_max": {"io": "in", "adaptiveShape": True},
            "output_value": {"io": "out"},
        }

        super().__init__(node_name=self.nodeName, terminals=terminals, alias=alias)

        if np.isscalar(input_value):
            input_value = np.atleast_1d(input_value)
        self.init_array_input('input_value', input_value, shape, (1,), output_name='output_value')
        self.input_min = DataElement(self, 'input_min', input_min)
        self.input_max = DataElement(self, 'input_max', input_max)
        self.input_value_interval = Parameter(self, 'input_value_interval', input_value_interval, kind='interval')
        self.output_value_interval = Parameter(self, 'output_value_interval', output_value_interval, kind='interval')
        self.output_value = DataElement(self, 'output_value', np.zeros(self.shape.value))

    def validate_parameters(self, changes):
        shape = super().validate_parameters(changes)
        for bound in (self.input_min, self.input_max):
            if bound.value is None:
                continue
            if bound.dtype.kind not in 'biuf' or np.broadcast_shapes(bound.shape, shape) != shape:
                raise ValueError(f'{bound.name} must broadcast to input shape {shape}')

    def c_update(self):
        low, high = self.input_min.value, self.input_max.value
        if low is None and high is None:
            inputs, outputs = remap_ranges(self.input_value_interval.value, self.output_value_interval.value)
            self.output_value.value[:] = np.interp(self.input_value.value, inputs, outputs)
            return

        input_start, input_end = self.input_value_interval.value
        low = np.asarray(input_start if low is None else low, dtype=float)
        high = np.asarray(input_end if high is None else high, dtype=float)
        span = high - low
        output = self.output_value.value
        output.fill(0)
        np.divide(self.input_value.value - low, span, out=output, where=np.isfinite(span) & (span != 0))
        np.clip(output, 0, 1, out=output)
        start, end = self.output_value_interval.value
        output *= end - start
        output += start
