"""Filter the whole track once and project it onto the Buffer frame grid."""
import numpy as np
from scipy.signal import sosfilt

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.offline.frame_features import OfflineBuffer, frames_view
from backend.nodes.shared.lowpass import butter_lowpass
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class OfflineLowpass(CNode, AudioUpdatable):
    playback_sources = {'data': 'buffer'}
    nodeName = 'OfflineLowpass'
    ui = {
        'title': 'Lowpass',
        'description': 'Apply a fourth-order Butterworth low-pass to the track and keep the Buffer frame grid.',
        'category': 'auditory',
        'fields': [
            {'name': 'buffer', 'control': 'port', 'nodeTypes': ['OfflineBuffer']},
            {'name': 'cutoff', 'control': 'slider', 'unit': 'Hz'},
        ],
        'views': [{'kind': 'waveform', 'data': 'data', 'label': 'Filtered waveform', 'frameAxis': 0}],
    }

    def __init__(self, buffer=None, cutoff=160, alias=None):
        super().__init__(self.nodeName, {'buffer': {'io': 'in', 'adaptiveShape': True}, 'data': {'io': 'out'}}, alias=alias)
        default = np.zeros((1, 2, 1024), dtype=np.float32)
        self.buffer = DataElement(self, 'buffer', default if buffer is None else buffer)
        upstream = self.buffer._value_source
        self.source = upstream.node if upstream is not None else None
        if buffer is not None and (self.source is None or self.source.nodeName != OfflineBuffer.nodeName
                                   or upstream is not self.source.data):
            raise ValueError('Connect the data output of an offline Buffer')
        self.cutoff = Parameter(self, 'cutoff', cutoff, minimum=20, maximum=1000)
        self.data = DataElement(self, 'data', self.buffer.value)

    def validate_parameters(self, changes):
        if self.source is not None and changes.get('cutoff', self.cutoff.value) >= self.source.rate / 2:
            raise ValueError('Lowpass cutoff must be below half the sample rate')

    def c_update(self):
        if self.source is None:
            return
        source = self.source
        coefficients = butter_lowpass(self.cutoff.value, source.rate, order=4, output='sos')
        filtered = sosfilt(coefficients, source.indata.value, axis=0).astype(np.float32)
        self.data.value = frames_view(filtered, int(source.length.value), source.stride)
