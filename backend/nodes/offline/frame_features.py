"""Offline versions of the per-frame feature nodes."""
import numpy as np

from config import FFT_SIZE
from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.shared import frame_metrics
from backend.nodes.shared.amplitude_spectrum import (
    DEFAULT_WEIGHTING, FFT_BINS, LEVEL, MAGNITUDE, SPECTRUM_FIELDS, SpectrumControls, read_rate,
)
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def frames_view(audio, length, stride):
    if audio.ndim != 2 or not all(audio.shape) or audio.dtype.kind not in 'fiu':
        raise ValueError('Connect whole-track audio shaped samples × channels')
    padded = np.pad(audio, ((length // 2, length - length // 2 - 1), (0, 0)))
    return padded_frames(padded, length, stride)


def padded_frames(audio, length, stride):
    return np.lib.stride_tricks.sliding_window_view(audio, length, axis=0)[::stride]


class OfflineBuffer(CNode):
    nodeName = 'OfflineBuffer'
    playback_grids = {'data': ('frame_ms', None)}
    ui = {
        'title': 'Buffer', 'description': 'Frame the entire track on one analysis grid.',
        'category': 'offline', 'fields': [
            {'name': 'indata', 'control': 'port', 'label': 'Audio'},
            {'name': 'sample_rate', 'control': 'port', 'unit': 'Hz'},
            {'name': 'length', 'control': 'slider', 'label': 'Window samples', 'rebuild': True},
            {'name': 'hop_ms', 'control': 'slider', 'label': 'Hop', 'unit': 'ms', 'rebuild': True},
        ], 'views': [{'kind': 'waveform', 'data': 'data', 'label': 'Buffer waveform', 'frameAxis': 0}],
    }

    def __init__(self, indata=None, sample_rate=None, length=1024, hop_ms=10, alias=None):
        super().__init__(self.nodeName, {'indata': {'io': 'in', 'adaptiveShape': True}, 'sample_rate': {'io': 'in'},
                                        'data': {'io': 'out'},
                                        'frame_ms': {'io': 'out', 'label': 'Frame duration (ms)', 'untimed': True}}, alias=alias)
        self.indata = DataElement(self, 'indata', np.zeros((1, 2), dtype=np.float32) if indata is None else indata)
        self.sample_rate = DataElement(self, 'sample_rate', np.array([44100]) if sample_rate is None else sample_rate)
        self.length = Parameter(self, 'length', length, minimum=16, maximum=16384, integer=True)
        self.hop_ms = Parameter(self, 'hop_ms', hop_ms, minimum=1, maximum=1000, integer=True)
        self.rate = read_rate(self.sample_rate.value)
        self.stride = max(1, round(self.rate * hop_ms / 1000))
        self.data = DataElement(self, 'data', frames_view(np.asarray(self.indata.value), int(length), self.stride))
        self.frame_ms = DataElement(self, 'frame_ms', np.array([1000 * self.stride / self.rate]))

    def validate_parameters(self, changes):
        if changes:
            raise ValueError('Configure Buffer to change its frame grid')




def frame_batches(length):
    return (slice(first, min(first + 128, length)) for first in range(0, length, 128))


class OfflineAmplitudes(SpectrumControls, CNode, AudioUpdatable):
    nodeName = 'OfflineAmplitudeSpectrum'
    legacy_names = ('OfflineAmplitudes',)
    playback_sources = {'data': 'buffer'}
    ui = {
        'title': 'Amplitudes', 'description': 'Measure the frequency spectrum of every audio frame.',
        'category': 'offline', 'fields': SPECTRUM_FIELDS, 'views': [
            {'kind': 'bars', 'data': 'data', 'label': 'Amplitudes', 'frameAxis': 0},
            {'kind': 'bars', 'data': 'frequencies', 'label': 'Frequencies', 'unit': 'Hz'},
        ],
    }

    def __init__(
        self, buffer=None, min_frequency=None, max_frequency=None, fft_size=FFT_SIZE, freq_bins=None,
        powering=DEFAULT_WEIGHTING, alias=None, mode=FFT_BINS, output_scale=LEVEL, sample_rate=None,
    ):
        super().__init__(self.nodeName, {'buffer': {'io': 'in', 'adaptiveShape': True}, 'sample_rate': {'io': 'in'},
                                        'frequencies': {'io': 'out'}, 'data': {'io': 'out'}}, alias=alias)
        self.buffer = DataElement(self, 'buffer', np.zeros((1, 2, fft_size)) if buffer is None else buffer)
        frames = np.asarray(self.buffer.value)
        if frames.ndim != 3 or not all(frames.shape):
            raise ValueError('Connect Buffer frames')
        self.init_spectrum_input(frames.shape[-1], sample_rate)
        self.fft_size.editable = False
        self.init_spectrum_controls(self.fft_size.value, self.resolved_rate, mode, output_scale,
                                    min_frequency, max_frequency, freq_bins, powering)
        self.frequencies = DataElement(self, 'frequencies', self.bins.frequencies)
        self.data = DataElement(self, 'data', np.zeros((len(frames), len(self.bins.frequencies)), dtype=np.float32))

    @classmethod
    def migrate_graph(cls, node, graph):
        super().migrate_graph(node, graph)
        if node['type'] == 'OfflineAmplitudes':
            parameters = node.setdefault('parameters', {})
            parameters.setdefault('output_scale', MAGNITUDE)
            parameters.setdefault('sample_rate', [44100])

    def c_update(self):
        for batch in frame_batches(len(self.data.value)):
            self.data.value[batch] = self.process_spectrum(self.buffer.value[batch])


class OfflineFeature(CNode, AudioUpdatable):
    inputs = ('buffer_data',)
    rank = 3
    feature_shape = ()

    def init_feature(self, values, alias):
        self.playback_sources = {'data': self.inputs[0]}
        super().__init__(self.nodeName, {**{name: {'io': 'in', 'adaptiveShape': True} for name in self.inputs},
                                         'data': {'io': 'out'}}, alias=alias)
        self.sources = []
        for name, value in zip(self.inputs, values):
            element = DataElement(self, name, value)
            vars(self)[name] = element
            self.sources.append(element)
        signal = np.asarray(self.sources[0].value)
        if signal.ndim != self.rank or not all(signal.shape):
            raise ValueError('Connect frame-aligned feature data')
        self.data = DataElement(self, 'data', np.zeros((len(signal), *self.feature_shape), dtype=np.float32))

    def c_update(self):
        source, *constants = self.sources
        fixed = [item.value for item in constants]
        for batch in frame_batches(len(self.data.value)):
            self.data.value[batch] = self.measure(source.value[batch], *fixed)


def feature_ui(title, inputs):
    return {'title': title, 'description': 'Measure this feature once per analysis frame.', 'category': 'features',
            'fields': [{'name': name, 'control': 'port'} for name in inputs],
            'views': [{'kind': 'history', 'data': 'data', 'label': title}]}


class OfflineWaveformFeature(OfflineFeature):
    def __init__(self, buffer_data=None, alias=None):
        frames = np.zeros((1, 2, 16)) if buffer_data is None else buffer_data
        self.init_feature((frames,), alias)


class OfflineRMS(OfflineWaveformFeature):
    nodeName = 'OfflineRMS'
    ui = feature_ui('RMS', ('buffer_data',))
    measure = staticmethod(frame_metrics.rms)


class OfflineCrestFactor(OfflineWaveformFeature):
    nodeName = 'OfflineCrestFactor'
    ui = feature_ui('Crest Factor', ('buffer_data',))
    measure = staticmethod(frame_metrics.crest_factor)


class OfflineZeroCrossingRate(OfflineWaveformFeature):
    nodeName = 'OfflineZeroCrossingRate'
    ui = feature_ui('Zero Crossing Rate', ('buffer_data',))
    measure = staticmethod(frame_metrics.zero_crossing_rate)


class OfflineSinPeriodicity(OfflineWaveformFeature):
    nodeName = 'OfflineSinPeriodicity'
    ui = {**feature_ui('Sin Periodicity', ('buffer_data',)),
          'description': 'Count zero crossings in the mono waveform of each frame.'}
    measure = staticmethod(frame_metrics.mono_zero_crossing_count)


class OfflineMidSideEnergy(OfflineWaveformFeature):
    nodeName = 'OfflineMidSideEnergy'
    ui = {**feature_ui('Mid Side Energy', ('buffer_data',)),
          'description': 'Measure stereo center and side energy in each frame.'}
    feature_shape = (2,)

    @staticmethod
    def measure(audio):
        if audio.shape[-2] == 1:
            mid = frame_metrics.mean_square(audio[:, 0])
            return np.stack((mid, np.zeros_like(mid)), axis=-1)
        return frame_metrics.mid_side_energy(audio)


class OfflineEntropy(OfflineFeature):
    nodeName = 'OfflineEntropy'
    inputs = ('amplitudes',)
    rank = 2
    ui = feature_ui('Entropy', inputs)
    measure = staticmethod(frame_metrics.entropy)

    def __init__(self, amplitudes=None, alias=None):
        self.init_feature((np.zeros((1, 2)) if amplitudes is None else amplitudes,), alias)


class OfflineSpectralCentroid(OfflineFeature):
    nodeName = 'OfflineSpectralCentroid'
    inputs = ('amplitudes', 'frequencies')
    rank = 2
    ui = feature_ui('Spectral Centroid', inputs)
    measure = staticmethod(frame_metrics.spectral_centroid)

    def __init__(self, amplitudes=None, frequencies=None, alias=None):
        self.init_feature((np.zeros((1, 2)) if amplitudes is None else amplitudes,
                           np.zeros(2) if frequencies is None else frequencies), alias)


class OfflineOnsetStrength(OfflineFeature):
    nodeName = 'OfflineOnsetStrength'
    inputs = ('amplitudes',)
    rank = 2
    ui = {**feature_ui('Onset Strength', inputs), 'description': 'Detect spectral attacks above a moving noise floor.'}

    def __init__(self, amplitudes=None, alias=None):
        self.init_feature((np.zeros((1, 2)) if amplitudes is None else amplitudes,), alias)

    def c_update(self):
        self.data.value[:] = spectral_onsets(self.amplitudes.value)


def spectral_onsets(amplitudes):
    flux = np.empty(len(amplitudes), dtype=float)
    flux[0] = frame_metrics.spectral_flux(amplitudes[0], 0)
    for batch in frame_batches(len(flux) - 1):
        current = slice(batch.start + 1, batch.stop + 1)
        flux[current] = frame_metrics.spectral_flux(amplitudes[current], amplitudes[batch])
    return frame_metrics.onset_strength(flux)[0]


FEATURE_NODES = (OfflineBuffer, OfflineAmplitudes, OfflineRMS, OfflineCrestFactor, OfflineZeroCrossingRate, OfflineSinPeriodicity,
                 OfflineMidSideEnergy, OfflineEntropy, OfflineSpectralCentroid, OfflineOnsetStrength)
