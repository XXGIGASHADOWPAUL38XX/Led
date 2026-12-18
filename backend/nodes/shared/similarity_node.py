"""Measure overlap between broadcast-compatible nonnegative feature arrays."""
import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.shared.array_ops import axis_index
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def overlap_similarity(left, right, axis=-1):
    left, right = np.broadcast_arrays(left, right)
    axis = axis_index(axis, left.ndim)
    left = np.atleast_2d(np.moveaxis(left, axis, -1))
    right = np.atleast_2d(np.moveaxis(right, axis, -1))
    result = np.zeros(left.shape[:-1])
    # Reduce one block at a time so long lag windows need only one frame × feature scratch array.
    for block in np.ndindex(left.shape[:-2]):
        a, b = left[block], right[block]
        measure = np.minimum(a, b)
        if measure.min(initial=0) < 0:
            raise ValueError('Similarity requires nonnegative inputs')
        overlap = measure.sum(axis=-1, dtype=float)
        np.maximum(a, b, out=measure)
        total = measure.sum(axis=-1, dtype=float)
        if not np.isfinite(total).all():
            raise ValueError('Similarity requires finite inputs')
        np.divide(overlap, total, out=result[block], where=total > 0)
    return result


class SimilarityNode(CNode, AudioUpdatable):
    """Sum feature minima divided by the sum of maxima along a chosen axis."""

    nodeName = 'Similarity'
    ui = {
        'title': 'Similarity',
        'description': 'Compare nonnegative features from 0 to 1. Compatible inputs broadcast, and silence scores 0.',
        'category': 'features',
        'fields': [{'name': 'left', 'control': 'port', 'label': 'Reference'},
                   {'name': 'right', 'control': 'port', 'label': 'Comparison'},
                   {'name': 'axis', 'control': 'slider', 'label': 'Feature axis', 'rebuild': True}],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Similarity'}],
    }

    def __init__(self, left=None, right=None, axis=-1, alias=None):
        super().__init__(self.nodeName, {'left': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
                                        'right': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
                                        'data': {'io': 'out'}}, alias=alias)
        self.left = DataElement(self, 'left', np.zeros(1) if left is None else left)
        self.right = DataElement(self, 'right', np.zeros(1) if right is None else right)
        self.axis = Parameter(self, 'axis', axis, minimum=-16, maximum=15, integer=True)
        self.data = DataElement(self, 'data', None)
        self.c_update()

    def c_update(self):
        self.data.value = overlap_similarity(self.left.value, self.right.value, self.axis.value)
