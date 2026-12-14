"""Compile a numeric output pipeline once and publish its result once per tick."""
from functools import partial

import numpy as np

from backend.components.elements.parameters import DataElement
from .array_ops import REDUCTIONS, axis_index, plan_reshape, plan_slice, plan_transpose, reduction_axes, remap_ranges
from .history import HistoryWindow


SHAPE_PRESERVING = {'remap', 'reverse', 'clip', 'threshold', 'power', 'log1p', 'unit_sum'}


def unit_sum(value):
    total = value.sum()
    return value / total if total else np.zeros_like(value)


def compile_step(spec, shape):
    kind = spec['kind']
    if kind in REDUCTIONS:
        axes = reduction_axes(spec.get('axes'), len(shape))
        output = tuple(size for axis, size in enumerate(shape) if axes is not None and axis not in axes)
        if any(size == 0 for axis, size in enumerate(shape) if axes is None or axis in axes):
            raise ValueError('Cannot reduce an empty axis')
        return output or (1,), partial(REDUCTIONS[kind], axis=axes)
    if kind == 'log1p':
        return shape, np.log1p
    if kind == 'unit_sum':
        return shape, unit_sum
    if kind == 'standard_deviation':
        return (1,), np.std
    if kind == 'nonzero_count':
        return (1,), np.count_nonzero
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
    if kind == 'power':
        return shape, lambda value: np.float_power(value, spec['exponent'])
    if kind == 'reshape':
        output = plan_reshape(shape, spec['shape'])
        return output, lambda value: value.reshape(output)
    if kind == 'transpose':
        axes, output = plan_transpose(shape, spec.get('axes'))
        return output, lambda value: value.transpose(axes)
    if kind == 'reverse':
        return shape, partial(np.flip, axis=axis_index(spec['axis'], len(shape)))
    if kind == 'window':
        length = spec['end'] - spec['start'] + 1
        return (length, *shape), None
    raise ValueError(f'Unknown transform {kind}')


class TransformOutput:
    nodeName = 'TransformOutput'

    def __init__(self, source, name, chain, resolve, clock, future):
        self.source = source
        self.name = source.node.name
        self.chain = chain
        self.resolve = resolve
        self.clock = clock
        self.future = future
        self.steps = []
        self.shape = None
        self.output = DataElement(source.node, name, None, register_in_node=False)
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
                    apply = self._window(spec, shape, index)
                else:
                    apply = self._stateless(apply)
                steps.append(apply)
                shape = output
            self.steps = steps
        for apply in self.steps:
            value = np.atleast_1d(apply(value, append))
        previous = self.output.value
        if (previous is None or previous.shape != value.shape or previous.dtype != value.dtype
                or previous.strides != value.strides or previous.ctypes.data != value.ctypes.data):
            self.output.value = value
        else:
            self.output.valueChanged.emit(previous)

    @staticmethod
    def _stateless(apply):
        return lambda value, _append: apply(value)

    def _window(self, spec, shape, index):
        start, end = spec['start'], spec['end']
        initial = spec.get('initial', 0)
        past_end = min(end, 0)
        past_count = max(0, past_end - start + 1)
        history = HistoryWindow(shape, past_count, initial, -past_end) if past_count else None
        clock_ref = spec.get('frameSource')
        clock = self.resolve(clock_ref) if clock_ref else None
        first_future = max(1, start)
        if end > 0:
            HistoryWindow.validate_memory(shape, end - start + 1, 0)
            output = np.full((end - start + 1, *shape), initial, dtype=float)
        last_frame = last_epoch = None

        def update(value, append):
            nonlocal last_frame, last_epoch
            stamp = self.clock() if append else None
            epoch, stream_frame = stamp if stamp is not None else (None, None)
            frame = np.asarray(clock.value).item() if clock is not None and append else stream_frame
            if history is not None:
                if epoch != last_epoch:
                    history.reset()
                    last_frame = None
                if append and (stamp is None or stream_frame is not None) and (frame is None or frame != last_frame):
                    history.append(value)
                    last_frame = frame
                last_epoch = epoch
                if end <= 0:
                    return history.value
                output[:past_count] = history.value
            if append:
                output[past_count:] = self.future(index, first_future, end, shape, initial)
            return output

        return update
