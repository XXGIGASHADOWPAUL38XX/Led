"""Whole-track separation on an existing offline Buffer's analysis grid."""
from math import gcd

import numpy as np
from scipy.signal import resample_poly

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.offline.boundaries import track
from backend.nodes.offline.frame_features import OfflineBuffer, padded_frames
from backend.nodes.shared.music_stems import CHUNK, RATE, STEMS, separate_chunk
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


OPTIONS = {'All stems': 'all', **{stem.title(): stem for stem in STEMS}}


class OfflineMusicStems(CNode, AudioUpdatable):
    playback_sources = {stem: 'buffer' for stem in STEMS}
    nodeName = 'OfflineMusicStems'
    ui = {
        'title': 'Music Stems',
        'description': 'Separate complete tracks and return aligned frames for each selected stem.',
        'category': 'offline',
        'monitorOutputs': {stem: stem.title() for stem in STEMS},
        'fields': [
            {'name': 'buffer', 'control': 'port', 'nodeTypes': ['OfflineBuffer']},
            {'name': 'stem', 'label': 'Stem outputs', 'control': 'select', 'rebuild': True},
        ],
        'views': [{'kind': 'waveform', 'data': stem, 'label': stem.title(), 'frameAxis': 0} for stem in STEMS],
    }

    def __init__(self, buffer=None, alias=None, stem='all'):
        if stem not in OPTIONS.values():
            raise ValueError('Choose a supported stem')
        names = STEMS if stem == 'all' else (stem,)
        ports = {name: {'io': 'out', 'label': name.title()} for name in names}
        ports['buffer'] = {'io': 'in', 'adaptiveShape': True}
        super().__init__(self.nodeName, ports, alias=alias)
        self.buffer = DataElement(self, 'buffer', buffer)
        self.stem = Parameter(self, 'stem', stem, kind='choice', choices=OPTIONS)
        source = self.buffer._value_source
        self.source = source.node if source is not None else None
        if buffer is not None and (self.source is None or self.source.nodeName != OfflineBuffer.nodeName
                                   or source is not self.source.data):
            raise ValueError('Connect the data output of an offline Buffer')
        if self.source is None:
            self.samples, self.length, self.stride = 1, 1024, 441
        else:
            self.samples, channels = self.source.indata.shape
            if channels != 2:
                raise ValueError('Music Stems requires stereo audio')
            self.length, self.stride = int(self.source.length.value), self.source.stride
        self.names = names
        self.indices = [STEMS.index(name) for name in names]
        self.pcm = np.zeros((len(names), self.samples + self.length - 1, 2), dtype=np.float32)
        for name, padded in zip(names, self.pcm):
            vars(self)[name] = DataElement(self, name, padded_frames(padded, self.length, self.stride))

    def validate_parameters(self, changes):
        if 'stem' in changes:
            raise ValueError('Configure Music Stems to change its output ports')

    def stem_pcm(self):
        padding = self.length // 2
        return self.pcm[:, padding:padding + self.samples]

    def c_update(self):
        if self.source is None or track.get() is None:
            return
        audio = np.asarray(self.source.indata.value, dtype=np.float32)
        output = self.stem_pcm()
        divisor = gcd(self.source.rate, RATE)
        up, down = RATE // divisor, self.source.rate // divisor
        if up != down:
            audio = resample_poly(audio, up, down, axis=0)
        separated = output if up == down else np.empty((len(self.names), len(audio), 2), dtype=np.float32)
        try:
            for index, first in enumerate(range(0, len(audio), CHUNK)):
                chunk = separate_chunk(audio, index)[self.indices].transpose(0, 2, 1)
                separated[:, first:first + chunk.shape[1]] = chunk
        except ImportError as error:
            raise ValueError('Install TorchAudio in the backend environment to use Music Stems.') from error
        if separated is not output:
            output[:] = resample_poly(separated, down, up, axis=1)[:, :self.samples]
