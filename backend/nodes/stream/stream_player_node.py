from backend.components.elements.parameters import Parameter, DataElement, ReferenceElement
from bisect import bisect_right
import threading
from math import gcd
from typing import Callable

import numpy as np
import sounddevice as sd
from scipy.signal import resample_poly

from config import CHUNK_SIZE, SAMPLE_RATE, SEQUENCER_FRAME_MS
from backend.updatable.updatable import AudioUpdatable
from backend.components.elements.element_value import ElementValue
from backend.overrides.CNode import CNode

class StreamPlayerNode(CNode, AudioUpdatable):
    """Play stereo audio and expose channels-first blocks for analysis.

    Inputs `audio_in` shaped (samples, 2), `sample_rate_in` (Hz), and
    `enqueue_token` replace playback when the token changes. Output `chunk`
    has shape (2, chunk_size). Empty audio stops playback. Configure
    `chunk_size` and output `sample_rate`; enqueue resamples source tracks to
    that rate. `chunk_id` increments once per captured block, including silence.
    Each lookahead offset is measured in 50 ms frames and exposes a stereo chunk."""

    workspace_side = 'left'
    nodeName = "StreamPlayer"
    ui = {'title': 'Stream Player',
     'description': 'Play stereo audio and expose channels-first blocks. Each lookahead frame is 50 ms.',
     'category': 'stream',
     'fields': [{'name': 'audio_in', 'control': 'port'},
                {'name': 'sample_rate_in', 'control': 'port', 'unit': 'Hz'},
                {'name': 'enqueue_token', 'control': 'port'},
                {'name': 'sample_rate', 'control': 'slider', 'unit': 'Hz', 'rebuild': True},
                {'name': 'chunk_size', 'control': 'slider', 'rebuild': True},
                {'name': 'lookahead', 'label': 'Lookahead (frames)', 'control': 'number-list', 'rebuild': True},
                {'name': 'user_callback', 'control': 'managed'}],
     'views': [{'kind': 'meter', 'data': 'chunk_id', 'label': 'Chunk ID', 'open': False},
               {'kind': 'history', 'data': 'chunk', 'label': 'Chunk', 'open': False}],
     'actions': ['start', 'stop']}

    def __init__(
        self,
        audio_in: np.ndarray = np.zeros((0, 2), dtype=np.float32),
        sample_rate_in: int = SAMPLE_RATE,
        enqueue_token: int = 0,
        sample_rate: int = SAMPLE_RATE,
        chunk_size: int = CHUNK_SIZE,
        alias: str | None = None,
        user_callback: Callable[[np.ndarray, int, object, object], None] | None = None,
        lookahead: tuple[int, ...] = (),
    ) -> None:
        terminals = {
            "audio_in": {"io": "in"},
            "sample_rate_in": {"io": "in"},
            "enqueue_token": {"io": "in"},
            "chunk": {"io": "out"},
            "chunk_id": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals=terminals, alias=alias)
        self.audio_in = DataElement(self, 'audio_in', ElementValue(audio_in))
        self.sample_rate_in = DataElement(self, 'sample_rate_in', ElementValue(sample_rate_in))
        self.enqueue_token = DataElement(self, 'enqueue_token', ElementValue(enqueue_token))
        self.sample_rate = Parameter(self, 'sample_rate', sample_rate, minimum=8000, maximum=192000, integer=True)
        self.chunk_size = Parameter(self, 'chunk_size', chunk_size, minimum=16, maximum=65536, integer=True)
        self.chunk = DataElement(self, 'chunk', ElementValue(np.zeros((2, chunk_size), dtype=np.float32)))
        self.chunk_id = DataElement(self, 'chunk_id', np.zeros(1, dtype=np.int64))
        self.lookahead = Parameter(self, 'lookahead', self._offsets(lookahead), kind='number-list', minimum=0, integer=True)
        self._lookahead_chunks = {}
        for index, offset in enumerate(self.lookahead.value, start=1):
            name = f'lookahead_{index}'
            chunk = DataElement(self, name, np.zeros_like(self.chunk.value))
            vars(self)[name] = chunk
            self.pending_terminals[name] = {'io': 'out'}
            self._lookahead_chunks[name] = (offset, chunk)
        self.user_callback = ReferenceElement(self, "user_callback", user_callback)
        self._last_enqueue_token = int(self.enqueue_token.value)

        self._lock = threading.Lock()
        self._audio = np.zeros((0, 2), dtype=np.float32)
        self._song_ends = []
        self._cursor = 0
        self._stream = None
        self._running = False

    @staticmethod
    def _offsets(value):
        if type(value) not in (tuple, list) or any(type(offset) is not int or offset < 0 for offset in value):
            raise ValueError('Lookahead must be a list of nonnegative integer frame offsets')
        return tuple(value)

    def validate_parameters(self, changes):
        if 'lookahead' in changes:
            raise ValueError('Configure lookahead to rebuild its output terminals')

    def configure_graph(self, graph, parameters):
        count = len(self._offsets(parameters.get('lookahead', self.lookahead.value)))
        removed = set(tuple(self._lookahead_chunks)[count:])
        if any(edge['source']['nodeId'] == self.name() and edge['source']['element'] in removed
               for edge in graph['connections']):
            raise ValueError('Disconnect the removed lookahead outputs first')

    @staticmethod
    def _copy_chunk(target, audio, start, end):
        samples = audio[start:min(end, start + target.shape[1])]
        count = len(samples)
        target[:, :count] = samples.T
        if count < target.shape[1]:
            target[:, count:] = 0

    def _publish_lookahead(self, audio, start, track_end):
        rate = int(self.sample_rate.value)
        for frames, chunk in self._lookahead_chunks.values():
            samples = frames * rate * SEQUENCER_FRAME_MS // 1000
            self._copy_chunk(chunk.value, audio, start + samples, track_end)

    def publish_audio(self, audio, position):
        """Publish analyzer windows from decoded audio at the stream's sample rate."""
        start = int(position * self.sample_rate.value)
        self._copy_chunk(self.chunk.value, audio, start, len(audio))
        self._publish_lookahead(audio, start, len(audio))
        self.chunk_id.value[0] += 1

    def enqueue(self, audio, sr):
        arr = np.asarray(audio, dtype=np.float32)
        rate = int(self.sample_rate.value)
        if int(sr) != rate:
            factor = gcd(int(sr), rate)
            arr = resample_poly(arr, rate // factor, int(sr) // factor, axis=0).astype(np.float32)
        with self._lock:
            self._audio = np.vstack((self._audio, arr))
            self._song_ends.append(self._audio.shape[0])

    def remaining_seconds_to_song_end(self):
        with self._lock:
            for end in self._song_ends:
                if self._cursor < end:
                    return (end - self._cursor) / float(self.sample_rate.value)
        return None

    def _callback(self, outdata, frames, time, status):
        with self._lock:
            end = min(self._cursor + frames, self._audio.shape[0])
            take = max(0, end - self._cursor)
            outdata[:] = 0
            if take > 0:
                outdata[:take] = self._audio[self._cursor:end]
            block = outdata.T
            chunk_len = self.chunk.value.shape[1]
            self.chunk.value[:] = np.pad(block[:, :chunk_len], ((0, 0), (0, max(0, chunk_len - frames))))
            if self._lookahead_chunks:
                track = bisect_right(self._song_ends, self._cursor)
                track_end = self._song_ends[track] if track < len(self._song_ends) else end
                self._publish_lookahead(self._audio, self._cursor, track_end)
            self.chunk_id.value[0] += 1
            self._cursor = end

        if self.user_callback.value:
            self.user_callback.value(outdata, frames, time, status)

    def start(self):
        if self._running:
            return
        self._stream = sd.OutputStream(
            callback=self._callback,
            samplerate=int(self.sample_rate.value),
            channels=2,
            dtype="float32",
            blocksize=int(self.chunk.value.shape[1]),
        )
        self._stream.start()
        self._running = True

    def stop(self):
        if self._stream is not None:
            self._stream.stop()
            self._stream.close()
            self._stream = None
        self._running = False

    def c_update(self):
        token = int(self.enqueue_token.value)
        if token != self._last_enqueue_token:
            self.stop()
            arr = np.asarray(self.audio_in.value, dtype=np.float32)
            with self._lock:
                self._audio = np.zeros((0, 2), dtype=np.float32)
                self._song_ends = []
                self._cursor = 0
            if arr.shape[0] > 0:
                self.enqueue(arr, self.sample_rate_in.value)
                self.start()
            else:
                self.chunk.value[:] = 0
                for _, chunk in self._lookahead_chunks.values():
                    chunk.value[:] = 0
                self.chunk_id.value[0] += 1
            self._last_enqueue_token = token
        return self.chunk
