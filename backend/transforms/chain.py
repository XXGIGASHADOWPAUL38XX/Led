"""Compile a numeric output pipeline once and publish its result once per tick."""
from functools import partial

import numpy as np

from backend.components.elements.parameters import DataElement
from backend.nodes.shared.array_ops import RANKINGS, REDUCTIONS, axis_index, difference, interpolate_peak, normalize_range, peak_filter, plan_reshape, plan_slice, plan_transpose, ranked_pairs, reduction_axes, remap_ranges


SHAPE_PRESERVING = {'remap', 'reverse', 'sort', 'clip', 'threshold', 'peak_filter', 'power', 'log1p', 'unit_sum', 'normalize', 'abs', 'round'}


def unit_sum(value):
    total = value.sum()
    return value / total if total else np.zeros_like(value)


def compile_step(spec, shape):
    kind = spec['kind']
    if kind in REDUCTIONS:
        axes = reduction_axes(spec.get('axes'), len(shape))
        output = tuple(size for axis, size in enumerate(shape) if axes is not None and axis not in axes)
        if kind != 'nonzero_count' and any(size == 0 for axis, size in enumerate(shape) if axes is None or axis in axes):
            raise ValueError('Cannot reduce an empty axis')
        return output or (1,), partial(REDUCTIONS[kind], axis=axes)
    if kind == 'log1p':
        return shape, np.log1p
    if kind == 'abs':
        return shape, np.abs
    if kind == 'round':
        return shape, np.round
    if kind == 'unit_sum':
        return shape, unit_sum
    if kind == 'normalize':
        return shape, partial(normalize_range, axis=axis_index(spec.get('axis', -1), len(shape)))
    if kind == 'remap':
        inputs, outputs = remap_ranges(spec['inputRange'], spec['outputRange'])
        if inputs[0] == inputs[1]:
            raise ValueError('Remap input range must have a nonzero span')
        return shape, partial(np.interp, xp=inputs, fp=outputs)
    if kind == 'slice':
        selection, output = plan_slice(shape, spec['axis'], spec.get('start'), spec.get('end'))
        return output, lambda value: value[selection]
    if kind == 'select':
        axis = axis_index(spec['axis'], len(shape))
        index = spec['index']
        if not -shape[axis] <= index < shape[axis]:
            raise ValueError(f'Index {index} is out of bounds on axis {axis} of length {shape[axis]}')
        selection = (slice(None),) * axis + (index,)
        return (*shape[:axis], *shape[axis + 1:]) or (1,), lambda value: value[selection]
    if kind == 'clip':
        low, high = spec['min'], spec['max']
        if low > high:
            raise ValueError('Clip minimum must not exceed its maximum')
        return shape, partial(np.clip, a_min=low, a_max=high)
    if kind == 'threshold':
        return shape, lambda value: np.greater_equal(value, spec['cutoff']).astype(np.int8)
    if kind == 'peak_filter':
        axis = axis_index(spec.get('axis', -1), len(shape) or 1)
        return shape or (1,), partial(peak_filter, axis=axis, peaks=spec.get('peaks'), neighbors=spec.get('neighbors', 1))
    if kind == 'power':
        return shape, lambda value: np.float_power(value, spec['exponent'])
    if kind == 'difference':
        if not shape:
            raise ValueError('Difference requires an array')
        return (*shape[:-1], max(0, shape[-1] - 1)), partial(difference, absolute=spec.get('abs', True))
    if kind == 'reshape':
        output = plan_reshape(shape, spec['shape'])
        return output, lambda value: value.reshape(output)
    if kind == 'transpose':
        axes, output = plan_transpose(shape, spec.get('axes'))
        return output, lambda value: value.transpose(axes)
    if kind == 'reverse':
        return shape, partial(np.flip, axis=axis_index(spec['axis'], len(shape)))
    if kind == 'sort':
        return shape, partial(np.sort, axis=axis_index(spec.get('axis', -1), len(shape)))
    if kind in RANKINGS:
        axis = axis_index(spec.get('axis', -1), len(shape))
        return (*shape, 2), partial(ranked_pairs, axis=axis, descending=kind == 'argmax')
    if kind == 'interpolate_peak':
        axis = axis_index(spec.get('axis', -1), len(shape))
        return (*shape[:axis], *shape[axis + 1:]) or (1,), partial(interpolate_peak, axis=axis)
    if kind == 'window':
        if spec.get('mode') == 'difference':
            return shape, None
        length = spec['end'] - spec['start'] + 1
        return (length, *shape), None
    raise ValueError(f'Unknown transform {kind}')


class TransformOutput:
    nodeName = 'TransformOutput'

    def __init__(self, source, name, chain, window):
        self.source = source
        self.name = source.node.name
        self.chain = chain
        self.window = window
        self.steps = []
        self.shape = None
        self.output = DataElement(source.node, name, None, register_in_node=False)
        self.step_outputs = [DataElement(source.node, name, None, register_in_node=False) for _ in chain[:-1]]
        if chain:
            self.step_outputs.append(self.output)
        self._advance(False)

    def c_update(self):
        self._advance(True)

    def _advance(self, append):
        value = np.asarray(self.source.value)
        if value.dtype.kind not in 'biuf':
            raise ValueError('Transforms require a numeric array')
        if value.shape != self.shape:
            self.shape = shape = value.shape
            steps = []
            for index, spec in enumerate(self.chain):
                output, apply = compile_step(spec, shape)
                if apply is None:
                    apply = self.window(spec, shape, index)
                else:
                    apply = self._stateless(apply)
                steps.append(apply)
                shape = output
            self.steps = steps
        for index, apply in enumerate(self.steps):
            value = np.atleast_1d(apply(value, append))
            if index < len(self.step_outputs) - 1:
                self.step_outputs[index].value = value
        previous = self.output.value
        if (previous is None or previous.shape != value.shape or previous.dtype != value.dtype
                or previous.strides != value.strides or previous.ctypes.data != value.ctypes.data):
            self.output.value = value
        else:
            self.output.valueChanged.emit(previous)

    @staticmethod
    def _stateless(apply):
        return lambda value, _append: apply(value)
