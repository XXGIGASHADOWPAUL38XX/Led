"""Shape planning and array kernels shared by inline and standalone transforms."""
from math import prod

import numpy as np

from backend.components.elements.parameters import validate_shape


def first(value, axis=None):
    indices = tuple(0 if axis is None or index in axis else slice(None) for index in range(value.ndim))
    return value[indices]


def divide(value, axis=None):
    """Divide each slice left to right. A zero divisor makes that slice zero."""
    if axis is None:
        rows = value.ravel()
    elif not axis:
        return value
    elif len(axis) == 1:
        rows = np.moveaxis(value, axis[0], -1)
    else:
        kept = value.ndim - len(axis)
        moved = np.moveaxis(value, sorted(axis), range(kept, value.ndim))
        rows = moved.reshape((*moved.shape[:kept], prod(moved.shape[kept:])))
    with np.errstate(divide='ignore', invalid='ignore'):
        result = np.divide.reduce(rows, axis=-1, dtype=float)
    return np.where(np.any(rows[..., 1:] == 0, axis=-1), 0.0, result)


REDUCTIONS = {'average': np.mean, 'median': np.median, 'min': np.min, 'max': np.max, 'first': first, 'sum': np.sum,
              'product': np.prod, 'divide': divide, 'standard_deviation': np.std, 'nonzero_count': np.count_nonzero}
RANKINGS = {'argmin', 'argmax', 'argsort'}
RANK_PREVIEW_ROWS = 12


def ranked_pairs(value, axis, descending=False):
    if descending:
        # Reverse before and after the sort to keep ties in their original order.
        backward = np.argsort(np.flip(value, axis), axis=axis, kind='stable')
        indices = value.shape[axis] - 1 - np.flip(backward, axis)
    else:
        indices = np.argsort(value, axis=axis, kind='stable')
    ordered = np.take_along_axis(value, indices, axis=axis)
    dtype = np.uint64 if value.dtype.kind == 'u' else np.result_type(value.dtype, np.intp)
    return np.stack((indices, ordered), axis=-1, dtype=dtype, casting='unsafe')


def rank_preview(value, axis):
    axis = axis_index(axis, value.ndim - 1)
    selection = [0] * (value.ndim - 1)
    selection[axis] = slice(RANK_PREVIEW_ROWS)
    return value[tuple(selection)].copy()


def interpolate_peak(value, axis):
    """Estimate the maximum's position with a three-sample parabolic fit."""
    rows = np.moveaxis(value, axis, -1)
    last = rows.shape[-1] - 1
    if last < 0:
        return np.full(rows.shape[:-1], -1.0)
    winner = np.argmax(rows, axis=-1, keepdims=True)
    center = np.take_along_axis(rows, winner, axis=-1).astype(float)
    left = np.take_along_axis(rows, np.maximum(winner - 1, 0), axis=-1)
    right = np.take_along_axis(rows, np.minimum(winner + 1, last), axis=-1)
    with np.errstate(invalid='ignore', over='ignore'):
        left_drop = center - left
        right_drop = center - right
        span = left_drop + right_drop
        valid = (winner > 0) & (winner < last) & (span > 0) & np.isfinite(span)
        shift = np.divide(0.5 * (left_drop - right_drop), span, out=np.zeros_like(center), where=valid)
    return (winner + shift)[..., 0]


def difference(value, absolute=True):
    delta = np.diff(value)
    if absolute:
        np.abs(delta, out=delta)
    return delta


def peak_filter(value, axis=-1, peaks=None, neighbors=1):
    rows = np.moveaxis(np.atleast_1d(value), axis, -1)
    keep = np.ones(rows.shape, dtype=bool)
    for distance in range(1, min(neighbors + 1, rows.shape[-1])):
        keep[..., distance:] &= rows[..., distance:] >= rows[..., :-distance]
        keep[..., :-distance] &= rows[..., :-distance] >= rows[..., distance:]
    if peaks is not None and peaks < rows.shape[-1]:
        strongest = np.lexsort((rows, keep), axis=-1)[..., -peaks:]
        selected = np.take_along_axis(keep, strongest, axis=-1)
        keep.fill(False)
        np.put_along_axis(keep, strongest, selected, axis=-1)
    return np.moveaxis(np.where(keep, rows, 0), -1, axis)


def normalize_range(value, axis):
    scaled = np.asarray(value, dtype=float) - np.min(value, axis=axis, keepdims=True)
    span = scaled.max(axis=axis, keepdims=True)
    return np.divide(scaled, span, out=scaled, where=span != 0)


def axis_index(value, rank):
    if not -rank <= value < rank:
        raise ValueError(f'Axis must be between {-rank} and {rank - 1}')
    return int(value) % rank


def reduction_axes(axes, rank):
    if axes is None:
        return None
    axes = tuple(axis_index(axis, rank) for axis in (axes if type(axes) in (tuple, list) else (axes,)))
    if len(set(axes)) != len(axes):
        raise ValueError('Reduction axes must be unique')
    return axes


def plan_slice(shape, axis, start, end):
    axis = axis_index(axis, len(shape))
    selection = [slice(None)] * len(shape)
    selection[axis] = slice(start, end)
    size = len(range(*selection[axis].indices(shape[axis])))
    if size == 0:
        raise ValueError('Slice must select at least one element')
    return tuple(selection), (*shape[:axis], size, *shape[axis + 1:])


def plan_reshape(shape, target):
    target = validate_shape(target)
    if prod(shape) != prod(target):
        raise ValueError('Reshape must preserve the element count')
    return target


def plan_transpose(shape, axes):
    rank = len(shape)
    order = tuple(reversed(range(rank))) if axes is None else tuple(axis_index(axis, rank) for axis in axes)
    if sorted(order) != list(range(rank)):
        raise ValueError('Transpose must specify each axis exactly once')
    return order, tuple(shape[axis] for axis in order)


def remap_ranges(inputs, outputs):
    return (inputs, outputs) if inputs[0] <= inputs[1] else (inputs[::-1], outputs[::-1])
