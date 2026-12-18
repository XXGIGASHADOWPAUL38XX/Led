from collections import deque
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable
from .segment_fit import OnlineProfiles, fit_intervals, stable_groups


TRAIL_FRAMES = 25
MAX_INTERVAL_FRAMES = 2000
MAX_HISTORY_FRAMES = 12000
GROUP_LIMIT = 128
MODES = {'Audio features': 'features', 'Notes': 'notes'}


class OnsetIntervals:
    """Collect chronological rows between onsets, including the opening onset."""

    def __init__(self):
        self.cursor = self.start = None
        self.rows = []

    def advance(self, first, batch):
        if self.cursor is not None and first > self.cursor + 1:
            self.start = None
            self.rows.clear()
        offset = 0 if self.cursor is None else max(0, self.cursor + 1 - first)
        for index, row in enumerate(batch[offset:], offset):
            frame = first + index
            self.cursor = frame
            if row[0] > 0:
                if self.start is not None and self.rows:
                    yield self.start, np.asarray(self.rows)
                self.start = frame
                self.rows = []
            if self.start is not None:
                if len(self.rows) < MAX_INTERVAL_FRAMES:
                    self.rows.append(np.array(row[1:], copy=True))
                else:
                    self.start = None
                    self.rows.clear()


class SegmentClusteringNode(CNode, AudioUpdatable):
    """Match the current frame to an onset interval and group recent interval profiles."""

    nodeName = 'SegmentClustering'
    map_compatible = False
    input_shapes = {'frame_clock': (4,)}
    ui = {
        'title': 'Segment Clustering',
        'description': 'Group onset intervals in a rolling history and track matches by playback frame.',
        'category': 'features',
        'fields': [
            {'name': 'frames', 'control': 'port', 'label': 'Windowed onset, level and features'},
            {'name': 'frame_clock', 'control': 'port', 'label': 'Analysis clock'},
            {'name': 'mode', 'control': 'segmented', 'rebuild': True},
            {'name': 'similarity_cutoff', 'control': 'slider', 'label': 'Similarity cutoff'},
            {'name': 'seed_seconds', 'control': 'slider', 'label': 'Seed lookahead', 'unit': 's', 'rebuild': True},
            {'name': 'history_intervals', 'control': 'slider', 'label': 'Interval history', 'rebuild': True},
        ],
        'views': [
            {'kind': 'segment-groups', 'data': 'data', 'status': 'points', 'label': 'Feature groups',
             'visibleWhen': {'field': 'mode', 'value': 'features'}},
            {'kind': 'note-circle', 'data': 'data', 'label': 'Dominant notes',
             'visibleWhen': {'field': 'mode', 'value': 'notes'}},
            {'kind': 'meter', 'data': 'group_id', 'label': 'Group'},
            {'kind': 'meter', 'data': 'match_score', 'label': 'Match score'},
            {'kind': 'meter', 'data': 'pitch', 'label': 'Pitch class'},
        ],
    }

    def __init__(self, frames=None, frame_clock=None, mode='features', similarity_cutoff=0.5,
                 history_intervals=64, alias=None, seed_seconds=0):
        if mode not in MODES.values():
            raise ValueError('Unknown clustering mode')
        ports = {'frames': {'io': 'in', 'adaptiveShape': True}, 'frame_clock': {'io': 'in'}}
        ports.update({name: {'io': 'out'} for name in ('data', 'points', 'group_id', 'match_score', 'pitch')})
        super().__init__(self.nodeName, ports, alias=alias)
        self.frames = DataElement(self, 'frames', np.zeros((1, 14 if mode == 'notes' else 3)) if frames is None else frames)
        self.frame_clock = DataElement(self, 'frame_clock', frame_clock)
        self.mode = Parameter(self, 'mode', mode, kind='choice', choices=MODES)
        self.similarity_cutoff = Parameter(self, 'similarity_cutoff', similarity_cutoff, minimum=0, maximum=1)
        self.seed_seconds = Parameter(self, 'seed_seconds', seed_seconds, minimum=0, maximum=10, integer=True)
        self.history_intervals = Parameter(self, 'history_intervals', history_intervals, minimum=2,
                                           maximum=GROUP_LIMIT, integer=True)
        self.data = AnalysableElement(self, 'data', np.zeros((TRAIL_FRAMES, 4)))
        self.points = DataElement(self, 'points', np.zeros((GROUP_LIMIT, 3)))
        self.group_id = AnalysableElement(self, 'group_id', np.zeros(1, dtype=np.int64))
        self.match_score = AnalysableElement(self, 'match_score', np.zeros(1))
        self.pitch = AnalysableElement(self, 'pitch', np.full(1, -1, dtype=np.int64))
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='segment-fit')
        self.future = None
        self.epoch = None
        self.pending = False
        self._reset()
        self.validate_parameters({})

    def validate_parameters(self, changes):
        window = np.asarray(self.frames.value)
        if window.ndim != 2 or not (1 <= window.shape[0] <= 1000 and 3 <= window.shape[1] <= 130):
            raise ValueError('Connect a Window containing onset, level and feature columns')
        if self.mode.value == 'notes' and window.shape[1] != 14:
            raise ValueError('Notes mode requires onset, level and twelve pitch classes')

    def configuration_warning(self):
        if self.seed_seconds.value and self.parent is not None and self.parent.cluster_seeds.preparing(self):
            return f'Preparing {int(self.seed_seconds.value)} s clustering seed…'
        return None

    def parameters_changed(self, name):
        if name == 'similarity_cutoff':
            self.pending = bool(self.history)

    def _reset(self):
        if self.future is not None:
            self.future.cancel()
        self.future = None
        self.intervals = OnsetIntervals()
        self.history = deque(maxlen=int(self.history_intervals.value))
        self.pending = False
        self.groups = {}
        self.next_id = 1
        self.seed = self.online = None
        self.seed_end = None
        self.matches = {}
        self.last_frame = None
        self.points.value.fill(0)
        self._publish(-1, -1)

    def _accept_fit(self, intervals, labels, points, profiles, scores, pitches):
        cutoff = self.similarity_cutoff.value
        starts = np.asarray([start for start, _ in intervals])
        stable, self.groups, self.next_id = stable_groups(labels, starts, profiles, self.groups, self.next_id,
                                                         cutoff, self.mode.value)
        if len(self.groups) > GROUP_LIMIT:
            keep = sorted(self.groups, key=lambda group: (-len(self.groups[group][0]), group))[:GROUP_LIMIT]
            self.groups = {group: self.groups[group] for group in keep}
            stable[~np.isin(stable, keep)] = 0
        group_points = self.points.value
        group_points.fill(0)
        for row, id_ in enumerate(self.groups):
            group_points[row] = (id_, *points[stable == id_].mean(axis=0))
        length = 0
        matches = {}
        for (start, data), id_ in zip(intervals, stable):
            end = length + len(data)
            for frame, score, pitch in zip(range(start, start + len(data)), scores[length:end], pitches[length:end]):
                if id_ > 0 and score >= cutoff:
                    matches[frame] = (id_, score, pitch)
            length = end
        self.matches = matches

    def _accept_seed(self, seed):
        intervals, result = seed
        labels, _, profiles, _, _ = result
        observed = profiles[labels > 0]
        if not len(observed):
            self.seed = seed
            return
        if self.future is not None:
            self.future.cancel()
            self.future = None
        self._accept_fit(intervals, *result)
        self.seed = seed
        self.seed_end = intervals[-1][0] + len(intervals[-1][1])
        self.online = OnlineProfiles(self.mode.value, observed, self.groups, self.next_id, GROUP_LIMIT)
        self.pending = False
        for start, data in self.history:
            self._assign(start, data)

    def _assign(self, start, data):
        if start < self.seed_end:
            return
        cutoff = self.similarity_cutoff.value
        id_, scores, pitches, point = self.online.assign(data, cutoff)
        if not id_:
            return
        self.next_id = self.online.next_id
        if point is not None:
            row = len(self.online.ids) - 1
            self.points.value[row, 0] = id_
            self.points.value[row, 1:1 + len(point)] = point
        for frame, score, pitch in zip(range(start, start + len(data)), scores, pitches):
            if score >= cutoff:
                self.matches[frame] = (id_, score, pitch)

    def _fit(self):
        if self.future is not None and self.future.done():
            intervals, cutoff, result = self.future.result()
            self.future = None
            if cutoff == self.similarity_cutoff.value:
                self._accept_fit(intervals, *result)
        if self.pending and self.future is None:
            intervals = tuple(self.history)
            cutoff, mode = self.similarity_cutoff.value, self.mode.value
            self.future = self.executor.submit(lambda: (intervals, cutoff, fit_intervals(intervals, mode, cutoff)))
            self.pending = False

    def _publish(self, frame, time):
        group, score, pitch = self.matches.get(frame, (0, 0, -1))
        self.group_id.value[0] = group
        self.match_score.value[0] = score
        self.pitch.value[0] = pitch
        trail = self.data.value
        hop = time / frame if frame > 0 else 0
        for row, index in enumerate(range(frame - TRAIL_FRAMES + 1, frame + 1)):
            trail[row] = (time + (index - frame) * hop, *self.matches.get(index, (0, 0, -1)))

    def fit_ready(self):
        return self.future is not None and self.future.done()

    def c_update(self):
        clock = self.frame_clock.value
        if clock is None:
            return
        epoch, frame = tuple(clock[:2]), int(clock[2])
        if epoch != self.epoch or self.last_frame is not None and frame < self.last_frame:
            self._reset()
            self.epoch = epoch
        if frame < 0:
            return
        if self.last_frame != frame:
            new_intervals = list(self.intervals.advance(frame, self.frames.value))
            if new_intervals:
                self.history.extend(new_intervals)
                size = sum(len(data) for _, data in self.history)
                while size > MAX_HISTORY_FRAMES:
                    size -= len(self.history.popleft()[1])
                if self.online is None:
                    self.pending = True
                else:
                    for start, data in new_intervals:
                        self._assign(start, data)
                    self.matches = {index: match for index, match in self.matches.items()
                                    if index >= frame - MAX_HISTORY_FRAMES}
            self.last_frame = frame
        if self.seed_seconds.value and self.parent is not None:
            seed = self.parent.cluster_seeds.result(self)
            if seed is not None and seed is not self.seed:
                self._accept_seed(seed)
        if self.online is None:
            self._fit()
        self._publish(frame, clock[3])

    def close(self):
        self.executor.shutdown(wait=False, cancel_futures=True)
        super().close()
