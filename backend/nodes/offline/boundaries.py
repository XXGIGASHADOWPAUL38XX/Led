"""Inputs and named results for whole-track graphs."""
from contextvars import ContextVar

import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode


track = ContextVar('offline_track', default=None)
prior_results = ContextVar('offline_prior_results', default=None)
_preview_track = (np.zeros((1, 2), dtype=np.float32), 44100, '', '')


class TrackInput(CNode):
    nodeName = 'OfflineTrackInput'
    map_compatible = False
    ui = {
        'title': 'Track Input', 'description': 'The complete selected track in samples × channels.',
        'category': 'offline', 'fields': [],
        'views': [{'kind': 'track-waveform', 'data': 'audio', 'label': 'Audio'},
                  {'kind': 'meter', 'data': 'sample_rate', 'label': 'Sample rate'}],
    }

    def __init__(self, alias=None):
        super().__init__(self.nodeName, {name: {'io': 'out'} for name in ('audio', 'sample_rate', 'genre', 'track_id')}, alias=alias)
        audio, rate, genre, track_id = track.get() or _preview_track
        self.audio = DataElement(self, 'audio', audio)
        self.sample_rate = DataElement(self, 'sample_rate', np.array([rate]))
        self.genre = DataElement(self, 'genre', genre)
        self.track_id = DataElement(self, 'track_id', track_id)


class Result(CNode):
    nodeName = 'OfflineResult'
    map_compatible = False
    ui = {
        'title': 'Result', 'description': 'Publish a named result. A zero hop exports the whole value; a positive hop reads successive rows during playback.',
        'category': 'offline',
        'fields': [{'name': 'result_name', 'control': 'text', 'label': 'Name'},
                   {'name': 'hop_ms', 'control': 'slider', 'label': 'Series hop', 'unit': 'ms'},
                   {'name': 'frame_duration', 'control': 'port', 'label': 'Frame duration', 'unit': 'ms'},
                   {'name': 'stream_output', 'control': 'switch', 'label': 'Stream output'},
                   {'name': 'value', 'control': 'port'}], 'views': [],
    }

    input_shapes = {'frame_duration': (1,)}

    def __init__(self, value=None, result_name='result', alias=None, hop_ms=0, stream_output=True, frame_duration=None):
        super().__init__(self.nodeName, {'value': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
                                        'frame_duration': {'io': 'in'}}, alias=alias)
        self.value = DataElement(self, 'value', value)
        self.frame_duration = DataElement(self, 'frame_duration', frame_duration)
        self.result_name = Parameter(self, 'result_name', result_name, kind='text')
        self.hop_ms = Parameter(self, 'hop_ms', hop_ms, minimum=0, maximum=10000, integer=True)
        self.stream_output = Parameter(self, 'stream_output', stream_output, kind='boolean')

    def series_hop(self):
        if self.frame_duration.value is None:
            return self.hop_ms.value
        duration = np.asarray(self.frame_duration.value)
        if duration.shape != (1,) or not np.isfinite(duration[0]) or duration[0] <= 0:
            raise ValueError('Result frame duration must be one positive number in milliseconds')
        return float(duration[0])


class ResultInput(CNode):
    nodeName = 'OfflineResultInput'
    map_compatible = False
    ui = {
        'title': 'Offline Result Input', 'description': 'Read a complete result from another offline template on the same track.',
        'category': 'offline',
        'fields': [{'name': 'asset_id', 'control': 'offline-result', 'label': 'Offline result', 'rebuild': True},
                   {'name': 'result_name', 'control': 'text', 'hidden': True}],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Imported result'}],
    }

    def __init__(self, asset_id='', result_name='', alias=None):
        super().__init__(self.nodeName, {'data': {'io': 'out', 'adaptiveShape': True, 'untimed': True}}, alias=alias)
        self.asset_id = Parameter(self, 'asset_id', asset_id, kind='text')
        self.result_name = Parameter(self, 'result_name', result_name, kind='text')
        results = prior_results.get()
        if results is None:
            data = np.zeros(1)
        else:
            if not asset_id or not result_name:
                raise ValueError('Choose a template and result in Offline Result Input')
            value = results.get(asset_id, {}).get(result_name)
            if value is None:
                raise ValueError(f'Offline result {result_name!r} from {asset_id!r} is unavailable')
            data = value.data.view()
            data.flags.writeable = False
        self.data = DataElement(self, 'data', data)
