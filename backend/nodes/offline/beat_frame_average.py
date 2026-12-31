"""Average frame-aligned features over subdivisions of a detected beat grid."""
import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def beat_frame_average(values, frame_ms, hop_ms, origin_ms):
    count = len(values)
    windows = int(np.ceil((count * frame_ms - origin_ms) / hop_ms))
    edges = np.clip((origin_ms + np.arange(windows + 1) * hop_ms) / frame_ms, 0, count)
    indexes = np.minimum(edges.astype(np.intp), count - 1)
    integral = np.empty((count + 1, values.shape[1]), dtype=np.float64)
    integral[0] = 0
    np.cumsum(values, axis=0, dtype=np.float64, out=integral[1:])
    totals = integral[indexes] + (edges - indexes)[:, None] * values[indexes]
    widths = np.diff(edges)
    valid = widths > 0
    return (np.diff(totals, axis=0)[valid] / widths[valid, None]).astype(np.float32)


class BeatFrameAverage(CNode, AudioUpdatable):
    nodeName = 'OfflineBeatFrameAverage'
    playback_grids = {'data': ('hop_ms', 'origin_ms')}
    map_compatible = False
    input_shapes = {name: (1,) for name in ('frame_ms', 'bpm', 'beat_frame_ms')}
    ui = {
        'title': 'Beat Frame Average',
        'description': 'Average each feature over equal subdivisions of the detected beat grid.',
        'category': 'features',
        'fields': [
            {'name': 'features', 'control': 'port'},
            {'name': 'frame_ms', 'control': 'port', 'label': 'Source frame duration', 'unit': 'ms'},
            {'name': 'bpm', 'control': 'port', 'label': 'BPM'},
            {'name': 'beat_starts', 'control': 'port', 'label': 'Beat starts'},
            {'name': 'beat_frame_ms', 'control': 'port', 'label': 'Beat grid frame duration', 'unit': 'ms'},
            {'name': 'subdivisions', 'control': 'slider', 'label': 'Frames per beat', 'step': 1},
        ],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Averaged features', 'frameAxis': 0}],
    }

    def __init__(self, features=None, frame_ms=None, bpm=None, beat_starts=None, beat_frame_ms=None,
                 subdivisions=8, alias=None):
        super().__init__(self.nodeName, {
            'features': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'frame_ms': {'io': 'in'}, 'bpm': {'io': 'in'},
            'beat_starts': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'beat_frame_ms': {'io': 'in'},
            'data': {'io': 'out'},
            'hop_ms': {'io': 'out', 'untimed': True, 'label': 'Subdivision duration (ms)'},
            'origin_ms': {'io': 'out', 'untimed': True, 'label': 'Subdivision origin (ms)'},
        }, alias=alias)
        self.features = DataElement(self, 'features', np.zeros((1, 1)) if features is None else features)
        self.frame_ms = DataElement(self, 'frame_ms', np.array([20.0]) if frame_ms is None else frame_ms)
        self.bpm = DataElement(self, 'bpm', np.zeros(1) if bpm is None else bpm)
        self.beat_starts = DataElement(self, 'beat_starts', np.empty(0) if beat_starts is None else beat_starts)
        self.beat_frame_ms = DataElement(self, 'beat_frame_ms', np.array([14.0]) if beat_frame_ms is None else beat_frame_ms)
        self.subdivisions = Parameter(self, 'subdivisions', subdivisions, minimum=1, maximum=32, integer=True)
        self.data = DataElement(self, 'data', self.features.value)
        self.hop_ms = DataElement(self, 'hop_ms', np.array([20.0]))
        self.origin_ms = DataElement(self, 'origin_ms', np.zeros(1))

    def c_update(self):
        values = np.asarray(self.features.value)
        frame_ms, bpm, beat_frame_ms = (np.asarray(field.value).item()
                                       for field in (self.frame_ms, self.bpm, self.beat_frame_ms))
        if values.ndim != 2 or not np.isfinite(values).all():
            raise ValueError('Beat Frame Average needs a finite frames × features matrix')
        if not np.isfinite([frame_ms, bpm, beat_frame_ms]).all() or min(frame_ms, beat_frame_ms) <= 0 or bpm < 0:
            raise ValueError('Beat Frame Average needs a nonnegative BPM and positive frame durations')
        if bpm == 0 or not len(values):
            self.data.value = values
            self.hop_ms.value = np.array([frame_ms])
            self.origin_ms.value = np.zeros(1)
            return
        hop_ms = 60000 / (bpm * self.subdivisions.value)
        starts = np.asarray(self.beat_starts.value, dtype=float)
        if starts.ndim != 1 or not np.isfinite(starts).all():
            raise ValueError('Beat starts must be a finite vector of frame indexes')
        first_beat = starts[starts > 0].min(initial=np.inf)
        # Beat Grid inserts a zero at the beginning even when the first beat starts later.
        origin_ms = -((-first_beat * beat_frame_ms) % hop_ms) if np.isfinite(first_beat) else 0
        self.data.value = beat_frame_average(values, frame_ms, hop_ms, origin_ms)
        self.hop_ms.value = np.array([hop_ms])
        self.origin_ms.value = np.array([origin_ms])
