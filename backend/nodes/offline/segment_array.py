"""Split an array along an axis while preserving every original value."""
from math import prod

import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.shared.array_ops import axis_index
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def segment_boundaries(indexes, size):
    cuts = np.asarray(indexes)
    if (cuts.ndim != 1 or cuts.dtype.kind not in 'iuf' or not np.isfinite(cuts).all()
            or np.any((cuts < 0) | (cuts > size) | (cuts != np.floor(cuts)))
            or np.any(cuts[1:] <= cuts[:-1])):
        raise ValueError('Segment boundaries must be increasing integer indices within the selected axis')
    cuts = cuts.astype(np.intp, copy=False)
    if not size:
        return np.zeros(1, dtype=np.intp)
    return np.concatenate(([0], cuts[(cuts > 0) & (cuts < size)], [size]))


def pack_segments(data, boundaries):
    lengths = np.diff(boundaries)
    width = int(lengths.max(initial=0))
    shape = (len(lengths), width, *data.shape[1:])
    if np.all(lengths == width):
        return data.reshape(shape), lengths
    if prod(shape) * data.itemsize > max(data.nbytes, 256 * 1024**2):
        raise ValueError('These boundaries require more than 256 MiB of padded segment data')
    padded = np.zeros(shape, dtype=data.dtype)
    for row, (start, end) in enumerate(zip(boundaries[:-1], boundaries[1:])):
        padded[row, :end - start] = data[start:end]
    return padded, lengths


class SegmentArray(CNode, AudioUpdatable):
    """Split at indices along one axis and return padded rows and valid lengths."""

    nodeName = 'OfflineSegmentArray'
    map_compatible = False
    ui = {
        'title': 'Segment Array',
        'description': 'Split at index boundaries. Use Lengths to read each segment without its zero padding.',
        'category': 'transforms',
        'fields': [{'name': 'input_data', 'control': 'port', 'label': 'Signal'},
                   {'name': 'indexes', 'control': 'port', 'label': 'Boundaries'},
                   {'name': 'axis', 'control': 'slider', 'label': 'Axis', 'rebuild': True}],
        'views': [{'kind': 'segmented-array', 'data': 'input_data', 'label': 'Signal segments', 'open': True},
                  {'kind': 'bars', 'data': 'data', 'label': 'Segments'},
                  {'kind': 'bars', 'data': 'lengths', 'label': 'Lengths'}],
    }

    def __init__(self, input_data=None, indexes=None, axis=0, alias=None):
        super().__init__(self.nodeName, {
            'input_data': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'indexes': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'data': {'io': 'out', 'untimed': True},
            'lengths': {'io': 'out', 'untimed': True},
        }, alias=alias)
        self.input_data = DataElement(self, 'input_data', np.zeros(1) if input_data is None else input_data)
        self.indexes = DataElement(self, 'indexes', np.empty(0, dtype=np.intp) if indexes is None else indexes)
        self.axis = Parameter(self, 'axis', axis, minimum=-16, maximum=15, integer=True)
        data, _ = self.signal()
        # Upstream nodes may publish their real boundary indices on the first analysis tick.
        self.boundaries = segment_boundaries([], len(data))
        initial, lengths = pack_segments(data, self.boundaries)
        self.data = DataElement(self, 'data', initial)
        self.lengths = DataElement(self, 'lengths', lengths)

    def signal(self):
        data = np.asarray(self.input_data.value)
        if data.dtype.kind not in 'biuf':
            raise ValueError('Segment Array needs numeric or boolean data')
        axis = axis_index(self.axis.value, data.ndim)
        return np.moveaxis(data, axis, 0), axis

    def c_update(self):
        data, _ = self.signal()
        self.boundaries = segment_boundaries(self.indexes.value, len(data))
        padded, lengths = pack_segments(data, self.boundaries)
        self.data.value = padded
        self.lengths.value = lengths
