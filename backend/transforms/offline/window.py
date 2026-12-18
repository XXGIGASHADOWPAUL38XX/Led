"""Window operations on an already computed time axis."""
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from backend.nodes.shared.array_ops import axis_index


def time_axis(spec, rank):
    return axis_index(spec.get('axis', -1), rank)


def offline_window(spec, shape):
    if spec.get('frameSource') is not None:
        raise ValueError('Offline Window uses an array axis instead of a frame clock')
    axis = time_axis(spec, len(shape))
    start, end = spec['start'], spec['end']
    if spec.get('mode') == 'difference':
        def difference(value, _append):
            rows = np.moveaxis(value, axis, -1)
            delta = np.empty_like(rows, dtype=np.float32)
            np.subtract(rows, surrounding_mean(rows, -start, end), out=delta)
            np.abs(delta, out=delta)
            return np.moveaxis(delta, -1, axis)
        return difference
    if start == end == 0:
        return lambda value, _append: value[None, ...]
    length = end - start + 1
    if not shape[axis]:
        return lambda value, _append: np.empty((length, *shape), dtype=value.dtype)
    left = max(0, -start)
    padding = [(0, 0)] * len(shape)
    padding[axis] = (left, max(0, end))
    selection = [slice(None)] * len(shape)
    selection[axis] = slice(left + start, left + start + shape[axis])
    selection = tuple(selection)
    initial = spec.get('initial', 0)

    def apply(value, _append):
        if initial:
            value = value.astype(np.result_type(value.dtype, np.min_scalar_type(initial)), copy=False)
        padded = np.pad(value, padding, constant_values=initial)
        windows = sliding_window_view(padded, length, axis=axis)
        return np.moveaxis(windows[selection], -1, 0)

    return apply


def surrounding_mean(values, past, future):
    """Average available neighbors on the last axis, excluding the current frame."""
    frames = np.arange(values.shape[-1])
    first = np.maximum(0, frames - past)
    end = np.minimum(len(frames), frames + future + 1)
    counts = end - first - 1
    prefix = np.empty((*values.shape[:-1], len(frames) + 1), dtype=np.float64)
    prefix[..., 0] = 0
    np.cumsum(values, axis=-1, dtype=np.float64, out=prefix[..., 1:])
    total = prefix[..., end] - prefix[..., first] - values
    return np.divide(total, counts, out=values.astype(np.float64, copy=True), where=counts > 0)
