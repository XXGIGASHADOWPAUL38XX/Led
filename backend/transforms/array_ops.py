"""Shape planning and array kernels shared by inline and standalone transforms."""
from math import prod

import numpy as np

from backend.components.elements.parameters import validate_shape


REDUCTIONS = {'average': np.mean, 'median': np.median, 'min': np.min, 'max': np.max, 'sum': np.sum}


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
