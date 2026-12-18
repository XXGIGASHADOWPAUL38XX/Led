from functools import cache
from threading import Lock

import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable
from config import CHUNK_SIZE
from .audio_source import is_stream_input, stream_player_for_output
from .pcm_inference import PCMInferenceSession, PCMReplay


MODEL_RATE = 48000
TITLE = 'Voice Isolator'
INPUT_WARNING = 'Connect Stream Player’s Chunk output directly or through a Buffer.'
_model_lock = Lock()


@cache
def _load_model():
    from inworld import voice_isolation

    return voice_isolation.VoiceIsolator('voice-isolator-v1-realtime', mode='streaming',
                                         lookahead_frames=2, block_frames=8)


def _load_processor(rate):
    import soxr

    with _model_lock:
        model = _load_model()

    def make_processor():
        session = model.stream()
        if rate == MODEL_RATE:
            def process(block):
                return session.push(block.mean(axis=1))[None, :]
        else:
            to_model = soxr.ResampleStream(rate, MODEL_RATE, 1, dtype='float32', quality='LQ')
            from_model = soxr.ResampleStream(MODEL_RATE, rate, 1, dtype='float32', quality='LQ')

            def process(block):
                samples = to_model.resample_chunk(block.mean(axis=1))
                voice = session.push(samples) if samples.size else samples
                return from_model.resample_chunk(voice)[None, :]
        return process

    return make_processor, 0


class VoiceIsolatorNode(CNode, AudioUpdatable):
    nodeName = 'VoiceIsolator'
    map_compatible = False
    ui = {
        'title': TITLE,
        'description': 'Isolate voice from Stream Player audio. Outputs mono at the playback sample rate.',
        'category': 'stream',
        'fields': [{'name': 'audio', 'control': 'port', 'label': 'Audio in', 'nodeTypes': ['Buffer', 'StreamPlayer']}],
        'views': [{'kind': 'waveform', 'data': 'data', 'label': 'Isolated voice'}],
    }

    @classmethod
    def can_lookahead(cls):
        return True

    def __init__(self, audio=None, alias=None):
        super().__init__(self.nodeName, {'audio': {'io': 'in', 'acceptsShapes': [[2, 0]]},
                                       'data': {'io': 'out'}}, alias=alias)
        self.audio = DataElement(self, 'audio', np.zeros((2, CHUNK_SIZE), dtype=np.float32)
                                 if audio is None else audio, editable=False)
        self.validate_parameters({})
        self._silence = np.zeros((1, self.audio.shape[-1]), dtype=np.float32)
        self.data = AnalysableElement(self, 'data', self._silence)
        self._published = self._silence
        self._session = self._key = None

    def validate_parameters(self, changes):
        source = self.audio._value_source
        if source is not None and (not is_stream_input(source) or
                                   len(self.audio.shape) != 2 or self.audio.shape[0] != 2):
            raise ValueError(INPUT_WARNING)

    def configuration_warning(self):
        if self._session is not None:
            return self._session.warning
        return None if stream_player_for_output(self.audio._value_source) else INPUT_WARNING

    def c_update(self):
        player = stream_player_for_output(self.audio._value_source)
        if player is None:
            self._detach()
            self._publish(self._silence)
            return
        rate = int(player.sample_rate.value)
        shape = (1, self.audio.shape[-1])
        key = (player, rate, shape)
        if key != self._key:
            self._detach()
            self._silence = np.zeros(shape, dtype=np.float32)
            session = PCMReplay if player.replay else PCMInferenceSession
            self._session = session(TITLE, rate, shape, lambda: _load_processor(rate))
            self._key = key
        output = self._session.update(player.pcm_span())
        self._publish(self._silence if output is None else output)

    def _publish(self, value):
        if value is not self._published:
            self._published = value
            self.data.value = value

    def _detach(self):
        if self._session is not None:
            self._session.close()
            self._session = self._key = None

    def close(self):
        self._detach()
        super().close()
