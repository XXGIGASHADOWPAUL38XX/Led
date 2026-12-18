import numpy as np

from config import CHUNK_SIZE, SEQUENCER_FRAME_MS
from backend.components.elements import AnalysableElement
from backend.components.elements.parameters import DataElement, Parameter
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable
from . import hs_tasnet_runtime
from .audio_source import is_stream_input, stream_player_for_output


class HSTasNetStemNode(CNode, AudioUpdatable):
    """Select a stereo stem from a shared, sample-rate-matched separator."""

    nodeName = 'HSTasNetStem'
    map_compatible = False
    ui = {
        'title': 'HS-TasNet Stem',
        'description': 'Separate a stem from Stream Player audio, directly or through a Buffer.',
        'category': 'stream',
        'fields': [
            {'name': 'audio', 'control': 'port', 'label': 'Audio in', 'nodeTypes': ['Buffer', 'StreamPlayer']},
            {'name': 'stem', 'control': 'select', 'label': 'Stem'},
        ],
        'views': [{'kind': 'history', 'data': 'data', 'label': 'Stem audio'}],
    }

    @classmethod
    def can_lookahead(cls):
        return True

    def __init__(self, audio=None, stem='vocals', alias=None):
        super().__init__(self.nodeName, {
            'audio': {'io': 'in', 'acceptsShapes': [[2, 0]]},
            'data': {'io': 'out'},
        }, alias=alias)
        self._placeholder = audio is None
        self.audio = DataElement(self, 'audio', np.zeros((2, CHUNK_SIZE), dtype=np.float32) if self._placeholder else audio,
                                 editable=False)
        choices = {stem.title(): stem for stem in hs_tasnet_runtime.STEMS}
        self.stem = Parameter(self, 'stem', stem, kind='choice', choices=choices)
        self.validate_parameters({})
        self._silence = np.zeros(self.audio.shape, dtype=np.float32)
        self.data = AnalysableElement(self, 'data', self._silence)
        self._key = self._session = self._last_output = self._last_stem = None
        self._warning = None

    @staticmethod
    def migrate_graph(node, graph):
        node.get('parameters', {}).pop('sample_rate', None)
        old_input = {'nodeId': node['id'], 'element': 'sample_rate'}
        graph['connections'] = [edge for edge in graph['connections'] if edge['target'] != old_input]

    def _source(self):
        source = self.audio._value_source
        return source.node if source is not None else None

    def validate_parameters(self, changes):
        source = self.audio._value_source
        if source is None and self._placeholder:
            return
        shape = self.audio.shape
        if source is None or not is_stream_input(source) or len(shape) != 2 or shape[0] != 2:
            raise ValueError('Connect a stereo Buffer or Stream Player’s Chunk output to Audio in.')

    def configuration_warning(self):
        if self._source() is None:
            return 'Connect a stereo Buffer or Stream Player’s Chunk output to Audio in.'
        return self._session.warning if self._session is not None else self._warning

    def _detach(self):
        if self._session is not None:
            hs_tasnet_runtime.release(*self._key)
        self._session = self._key = None

    def c_update(self):
        source = self._source()
        if source is None:
            return
        player = stream_player_for_output(self.audio._value_source)
        rate = int(player.sample_rate.value) if player is not None else None
        shared = player is not None and int(player.analysis_hop_ms.value) < SEQUENCER_FRAME_MS
        replay = player is not None and (player.replay or shared)
        owner = (player.replay_source or player) if shared else source
        key = (owner, rate, self._silence.shape[-1], replay, shared)
        if key != self._key:
            self._detach()
            self._key = key
            try:
                if player is None:
                    raise ValueError('Connect Stream Player’s Chunk output to the Buffer.')
                self._session = hs_tasnet_runtime.acquire(*key[:3], replay=replay, shared=shared)
                self._warning = None
            except ValueError as error:
                if player is not None and player.replay:
                    raise
                self._warning = str(error)
        output = self._session.update(player.pcm_span()) if self._session is not None else None
        stem = self.stem.value
        if output is not self._last_output or stem != self._last_stem:
            self._last_output, self._last_stem = output, stem
            self.data.value = self._silence if output is None else output[hs_tasnet_runtime.STEMS.index(stem)]

    def close(self):
        self._detach()
        super().close()
