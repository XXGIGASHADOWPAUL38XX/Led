import numpy as np

from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable
from config import CHUNK_SIZE
from .audio_source import is_stream_input, stream_player_for_output
from .music_stem_runtime import RATE, STEMS, StemMonitor, track_stems


class MusicStemsNode(CNode, AudioUpdatable):
    """Expose four synchronized stems from shared, prebuffered playlist PCM."""

    nodeName = 'MusicStems'
    map_compatible = False
    ui = {
        'title': 'Music Stems',
        'description': 'Separate decoded playlist audio into drums, bass, vocals, and other.',
        'category': 'stream',
        'monitorOutputs': {stem: stem.title() for stem in STEMS},
        'fields': [{'name': 'audio', 'control': 'port', 'label': 'Audio in', 'nodeTypes': ['Buffer', 'StreamPlayer']}],
        'views': [{'kind': 'history', 'data': stem, 'label': stem.title(), 'open': False} for stem in STEMS],
    }

    def __init__(self, audio=None, alias=None):
        ports = {stem: {'io': 'out'} for stem in STEMS}
        ports['audio'] = {'io': 'in', 'acceptsShapes': [(2, 0)]}
        super().__init__(self.nodeName, ports, alias=alias)
        self.audio = DataElement(self, 'audio', np.zeros((2, CHUNK_SIZE)) if audio is None else audio, editable=False)
        self.frame_size = self.audio.shape[-1]
        self.buffer = np.zeros((len(STEMS), 2, self.frame_size), dtype=np.float32)
        self.outputs = {stem: AnalysableElement(self, stem, value) for stem, value in zip(STEMS, self.buffer)}
        self.drums, self.bass, self.other, self.vocals = self.outputs.values()
        self.archive = None
        self.last_span = None

    @classmethod
    def can_lookahead(cls):
        return True

    def validate_parameters(self, changes):
        source = self.audio._value_source
        if source is not None and (not is_stream_input(source) or self.audio.shape[0] != 2):
            raise ValueError('Connect stereo audio from a Stream Player or Buffer')

    def player(self):
        return stream_player_for_output(self.audio._value_source)

    def prepare(self, player, audio, first, last):
        self.archive = track_stems(player, audio)
        return self.archive.prepare(max(0, first - self.frame_size), last)

    def audio_monitor(self, stem, source, position):
        player = self.player()
        audio = source.at_rate(RATE)
        archive = self.archive = track_stems(player, audio)
        first = int(position * RATE)
        ready = bool(len(audio)) and archive.prepare(first, first + RATE // 10)
        return StemMonitor(archive.snapshot(), STEMS.index(stem), ready)

    def configuration_warning(self):
        player = self.player()
        if player is None:
            return 'Connect a Stream Player directly or through a Buffer.'
        if player.sample_rate.value != RATE:
            return 'Music Stems requires a 44,100 Hz Stream Player.'
        return self.archive.warning if self.archive is not None else 'Waiting for playlist audio…'

    def c_update(self):
        player = self.player()
        if player is None or player.sample_rate.value != RATE:
            return
        span = player.pcm_span()
        if span is self.last_span:
            return
        if span is not None:
            start = span.end - self.frame_size
            root = player.replay_source or player
            archive = root.stem_snapshot
            if archive is None:
                archive = self.archive = track_stems(player, span.audio)
                if not player.replay and not archive.prepare(max(0, start), span.end):
                    return
            self.buffer.fill(0)
            if not archive.copy(self.buffer, start, span.end):
                return
        else:
            self.buffer.fill(0)
        self.last_span = span
        for output, value in zip(self.outputs.values(), self.buffer):
            output.value = value
