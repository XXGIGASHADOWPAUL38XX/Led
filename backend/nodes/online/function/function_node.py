from backend.components.elements.parameters import Parameter, ArrayElement, DataElement, SequenceElement, ReferenceElement, validate_shape
import numpy as np

from config import FREQ_BINS
from backend.components.elements.analysable_element import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.nodes.shared.curves import sample_curve, validated_points, validated_slopes
from backend.overrides.CNode import CNode


def normalized_points(points) -> np.ndarray:
    points = np.asarray(points if points is not None else (), dtype=float).reshape(-1, 2)
    points = np.vstack((points, [[0.0, 0.0], [1.0, 1.0]]))
    points = np.clip(points, 0.0, 1.0)
    points = points[np.argsort(points[:, 0], kind='stable')]
    _, indices = np.unique(points[:, 0], return_index=True)
    return points[np.sort(indices)]


class FunctionNode(CNode):
    """Generate a spatial curve with connectable coordinates and segment bends.

    `points` contains normalized (x, y) pairs, `slopes` one bend per segment
    in [-1, 1] (0 = linear, bounded quadratic easing), and `point_ids` stable point identifiers. Inputs
    `point_<id>_x`, `point_<id>_y`, and `point_<id>_slope` accept one-element
    arrays; linked coordinates are clamped to [0, 1] and remain ordered.
    `controls` persists those source references. Input `input_data` supplies
    the trailing output shape, not its values; `number_points` sets length.
    Disconnecting the input retains the last output dimensions.
    Output `data` regenerates when controls or linked values change."""

    nodeName = 'Function'
    output_sizes = {'data': ('number_points', ())}
    ui = {
        "title": "Function",
        "description": "Generate a curve with editable points, segment slopes, and live control inputs.",
        "category": "function",
        "fields": [
            {"name": "input_data", "control": "port"},
            {"name": "number_points", "control": "slider", "label": "Points", "rebuild": True},
            {"name": "points", "control": "curve", "portsPrefix": "point_"},
            {"name": "slopes", "control": "array", "hidden": True},
            {"name": "point_ids", "control": "managed", "hidden": True},
            {"name": "controls", "control": "managed", "hidden": True},
        ],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(self, input_data: np.ndarray | None = None, number_points: int | None = None,
                 points=None, slopes=None, point_ids=None, controls=None, alias: str | None = None,
                 retained_shape=None):
        super().__init__(self.nodeName, {'input_data': {'io': 'in', 'adaptiveShape': True}, 'number_points': {'io': 'in'}, 'data': {'io': 'out'}}, alias=alias)
        points = validated_points(normalized_points(points) if point_ids is None else points)
        count = len(points)
        ids = list(point_ids) if point_ids is not None else [f'p{i}' for i in range(count)]
        slopes = validated_slopes(slopes, count)
        if len(ids) != count or len(set(ids)) != count or any(type(id) is not str or not id for id in ids):
            raise ValueError('Provide a unique ID for each point')
        self.input_data = DataElement(self, 'input_data', ElementValue(input_data))
        self.retained_shape = () if retained_shape is None else validate_shape(retained_shape)
        input_shape = np.shape(self.input_data.value) or self.retained_shape
        output_count = (input_shape[0] if input_shape else FREQ_BINS) if number_points is None else number_points
        self.number_points = Parameter(self, 'number_points', output_count, minimum=1, maximum=4096, integer=True)
        self.points = ArrayElement(self, 'points', points, min_value=0, max_value=1)
        self.slopes = ArrayElement(self, 'slopes', slopes, min_value=-1, max_value=1)
        self.point_ids = SequenceElement(self, 'point_ids', ids)
        self.controls = ReferenceElement(self, 'controls', controls or {})
        self.data = AnalysableElement(self, 'data', np.zeros(self._data_shape()))
        for i, id in enumerate(ids):
            values = {'x': points[i, 0], 'y': points[i, 1]}
            if i < count - 1:
                values['slope'] = slopes[i]
            for axis, value in values.items():
                name = f'point_{id}_{axis}'
                element = DataElement(self, name, self.controls.value.get(name, np.array([value], dtype=float)))
                if np.shape(element.value) != (1,) or not np.isfinite(element.value).all():
                    raise ValueError('Curve controls require one finite value')
                vars(self)[name] = element
                self.pending_terminals[name] = {'io': 'in'}
                element.valueChanged.connect(self._refresh_data)
        if self.controls.value.keys() - self.pending_terminals.keys():
            raise ValueError('Unknown curve control')
        self.number_points.valueChanged.connect(self._refresh_data)
        self.input_data.valueChanged.connect(self._refresh_data)
        self.points.valueChanged.connect(self._refresh_data)
        self.slopes.valueChanged.connect(self._refresh_data)
        self._refresh_data()

    def connect_input(self, name, source, parameters):
        if name.startswith('point_'):
            parameters.setdefault('controls', {})[name] = source
            return name, {}
        result = super().connect_input(name, source, parameters)
        if name == 'input_data':
            parameters.pop('retained_shape', None)
        return result

    def shape_bindings(self, bound_inputs, parameters):
        if 'input_data' in bound_inputs or parameters.get('input_data') is not None:
            ports = {'data': Ellipsis}
            if parameters.get('number_points') is None:
                ports['input_data'] = Ellipsis
            return {'number_points': ports}
        if parameters.get('retained_shape') is not None:
            return {'number_points': {'data': validate_shape(parameters['retained_shape'])[1:]}}
        return super().shape_bindings(bound_inputs, parameters)

    def disconnect_input(self, name, parameters):
        if name.startswith('point_'):
            parameters.setdefault('controls', {}).pop(name, None)
            return ()
        if name == 'input_data' and self.input_data.value is not None:
            parameters['retained_shape'] = list(self.data.value.shape)
        return super().disconnect_input(name, parameters)

    def _refresh_data(self, *_args):
        points = np.array(self.points.value)
        slopes = np.array(self.slopes.value)
        count = len(points)
        epsilon = 1e-6
        for i, id in enumerate(self.point_ids):
            x = self._control(f'point_{id}_x', points[i, 0])
            y = self._control(f'point_{id}_y', points[i, 1])
            low = points[i - 1, 0] + epsilon if i else 0
            high = 1 - (count - 1 - i) * epsilon
            points[i] = [np.clip(x, low, high), np.clip(y, 0, 1)]
            if i < count - 1:
                slopes[i] = np.clip(self._control(f'point_{id}_slope', slopes[i]), -1, 1)
        shape = self._data_shape()
        data = sample_curve(points, slopes, np.linspace(0, 1, shape[0]))
        self.data.value = np.broadcast_to(data.reshape(-1, *([1] * (len(shape) - 1))), shape).copy()

    def _control(self, name, fallback):
        element = vars(self)[name]
        return float(element.value[0]) if element._value_source is not None else fallback

    def _data_shape(self):
        shape = np.shape(self.input_data.value) or self.retained_shape
        return (int(self.number_points.value), *shape[1:])
