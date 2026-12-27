from backend.components.elements.parameters import Parameter, DataElement, ReferenceElement, SequenceElement
from bisect import bisect_right
from dataclasses import dataclass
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
from .offline_attachments import OfflineAttachments


@dataclass(frozen=True, eq=False, slots=True)
class PCMSpan:
    audio: np.ndarray
    start: int
    end: int
    epoch: tuple[int, int]
    stride: int
    track_start: int
    track_end: int
    genre: str = ''

    @property
    def origin(self):
        return self.track_start // self.stride * self.stride

    @property
    def frame(self):
        return (self.start - self.origin) // self.stride

    @property
    def last_frame(self):
        return (self.track_end - 1 - self.origin) // self.stride

    def at_frame(self, frame):
        boundary = self.origin + frame * self.stride
        start = max(boundary, self.track_start)
        end = min(boundary + self.stride, self.track_end)
        return PCMSpan(self.audio, start, end, self.epoch, self.stride, self.track_start, self.track_end, self.genre)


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
     'monitorOutputs': {'chunk': 'Mix'},
     'fields': [{'name': 'audio_in', 'control': 'port'},
                {'name': 'sample_rate_in', 'control': 'port', 'unit': 'Hz'},
                {'name': 'enqueue_token', 'control': 'port'},
                {'name': 'genre_in', 'control': 'port', 'label': 'Genre in'},
                {'name': 'sample_rate', 'control': 'slider', 'unit': 'Hz', 'rebuild': True},
                {'name': 'chunk_size', 'control': 'slider', 'rebuild': True},
                {'name': 'analysis_hop_ms', 'control': 'slider', 'label': 'Analysis hop', 'unit': 'ms', 'rebuild': True},
                {'name': 'lookahead', 'label': 'Lookahead (frames)', 'control': 'number-list', 'rebuild': True},
                {'name': 'offline_nodes', 'control': 'managed', 'hidden': True},
                {'name': 'user_callback', 'control': 'managed'}],
     'views': [{'kind': 'bars', 'data': 'frame_clock', 'label': 'Analysis clock', 'open': False},
               {'kind': 'meter', 'data': 'chunk_id', 'label': 'Chunk ID', 'open': False},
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
        analysis_hop_ms: int = SEQUENCER_FRAME_MS,
        offline_nodes=(),
        genre_in: str = '',
        offline_requirements=None,
    ) -> None:
        terminals = {
            "audio_in": {"io": "in"},
            "sample_rate_in": {"io": "in"},
            "enqueue_token": {"io": "in"},
            "genre_in": {"io": "in"},
            "chunk": {"io": "out"},
            "chunk_id": {"io": "out"},
            "frame_clock": {"io": "out"},
            "genre": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals=terminals, alias=alias)
        self.audio_in = DataElement(self, 'audio_in', ElementValue(audio_in))
        self.sample_rate_in = DataElement(self, 'sample_rate_in', ElementValue(sample_rate_in))
        self.enqueue_token = DataElement(self, 'enqueue_token', ElementValue(enqueue_token))
        self.genre_in = DataElement(self, 'genre_in', genre_in)
        self.genre = DataElement(self, 'genre', '')
        self.sample_rate = Parameter(self, 'sample_rate', sample_rate, minimum=8000, maximum=192000, integer=True)
        self.analysis_hop_ms = Parameter(self, 'analysis_hop_ms', analysis_hop_ms, minimum=5,
                                         maximum=SEQUENCER_FRAME_MS, integer=True)
        self.chunk_size = Parameter(self, 'chunk_size', chunk_size, minimum=16, maximum=65536, integer=True)
        self.chunk = DataElement(self, 'chunk', ElementValue(np.zeros((2, chunk_size), dtype=np.float32)))
        self.chunk_id = DataElement(self, 'chunk_id', np.zeros(1, dtype=np.int64))
        self.frame_clock = DataElement(self, 'frame_clock', np.full(4, -1.0))
        self.replay_source = None
        self.stem_snapshot = None
        self.lookahead = Parameter(self, 'lookahead', self._offsets(lookahead), kind='number-list', minimum=0, integer=True)
        self._lookahead_chunks = {}
        for index, offset in enumerate(self.lookahead.value, start=1):
            name = f'lookahead_{index}'
            chunk = DataElement(self, name, np.zeros_like(self.chunk.value))
            vars(self)[name] = chunk
            self.pending_terminals[name] = {'io': 'out'}
            self._lookahead_chunks[name] = (offset, chunk)
        self.user_callback = ReferenceElement(self, "user_callback", user_callback)
        self.offline_nodes = SequenceElement(self, 'offline_nodes', OfflineAttachments.ids(offline_nodes),
                                             register_in_node=False)
        self.offline = OfflineAttachments()
        self._last_enqueue_token = int(self.enqueue_token.value)

        self._lock = threading.Lock()
        self._audio = np.zeros((0, 2), dtype=np.float32)
        self._song_ends = []
        self._cursor = 0
        self._stream = None
        self._running = False
        self.replay = False
        self._pcm_epoch = 0
        self._pcm_span = None
        self.output_underruns = 0

    @staticmethod
    def _offsets(value):
        if type(value) not in (tuple, list) or any(type(offset) is not int or offset < 0 for offset in value):
            raise ValueError('Lookahead must be a list of nonnegative integer frame offsets')
        return tuple(value)

    def validate_parameters(self, changes):
        if {'lookahead', 'offline_nodes'} & changes.keys():
            raise ValueError('Configure Stream Player to rebuild its output terminals')

    def prepare_graph(self, subgraph):
        super().prepare_graph(subgraph)
        ports = self.parent.offline_outputs
        if ports is None:
            self.offline.bind(self, self.offline_nodes.value)
        else:
            self.offline.bind_group(self, ports)

    def configuration_warning(self):
        return self.offline.warning

    def configure_graph(self, graph, parameters):
        count = len(self._offsets(parameters.get('lookahead', self.lookahead.value)))
        removed = set(tuple(self._lookahead_chunks)[count:])
        removed.update(self.offline.ports_removed(OfflineAttachments.ids(
            parameters.get('offline_nodes', self.offline_nodes.value))))
        if any(edge['source']['nodeId'] == self.name() and edge['source']['element'] in removed
               for edge in graph['connections']):
            raise ValueError('Disconnect the removed Stream Player outputs first')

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

    def publish_audio(self, audio, position, discontinuity=False, *, original=None, genre='', offline_results=None):
        """Publish analyzer windows from decoded audio at the stream's sample rate."""
        rate = int(self.sample_rate.value)
        hop = int(self.analysis_hop_ms.value)
        stride = max(1, round(rate * hop / 1000))
        start = int(position * rate) if hop == SEQUENCER_FRAME_MS else round(position * 1000 / hop) * stride
        with self._lock:
            if discontinuity:
                self._pcm_epoch += 1
            span = PCMSpan(audio, start, min(start + stride, len(audio)),
                           (self._pcm_epoch, -1), stride, 0, len(audio), genre)
            self._pcm_span = span if span.end > span.start else None
        self._write_analysis_outputs(span)
        if offline_results is None:
            self.offline.update(self._pcm_span, rate, original)
        else:
            self.offline.publish_group(offline_results, 1000 * position)

    def publish_frame(self, span, offline_results=None):
        """Feed an isolated graph from decoded PCM without controlling playback."""
        with self._lock:
            self.replay = True
            self._pcm_span = span
        self._write_analysis_outputs(span)
        if self.replay_source is not None:
            self.offline.mirror(self.replay_source, span, int(self.sample_rate.value))
        elif offline_results is not None:
            elapsed_ms = 1000 * (span.start - span.track_start) / int(self.sample_rate.value)
            self.offline.publish_group(offline_results, elapsed_ms)

    def _write_clock(self, span):
        if span is not None and span.end > span.start:
            timestamp = (span.start - span.track_start) / int(self.sample_rate.value)
            self.frame_clock.value[:] = (*span.epoch, span.frame, timestamp)
        else:
            self.frame_clock.value[:] = -1

    def _write_analysis_outputs(self, span):
        if self.genre.value != span.genre:
            self.genre.value = span.genre
        self._copy_chunk(self.chunk.value, span.audio, span.start, span.track_end)
        self._publish_lookahead(span.audio, span.start, span.track_end)
        self._write_clock(span)
        self.chunk_id.value[0] += 1

    def pcm_span(self):
        with self._lock:
            return self._pcm_span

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

    def _write_output(self, outdata, frames, status):
        if status and status.output_underflow:
            self.output_underruns += 1
        end = min(self._cursor + frames, len(self._audio))
        take = end - self._cursor
        outdata[:take] = self._audio[self._cursor:end]
        outdata[take:] = 0
        self._cursor = end

    def _callback(self, outdata, frames, time, status):
        with self._lock:
            start = self._cursor
            self._write_output(outdata, frames, status)
            end = self._cursor
            track = bisect_right(self._song_ends, end - 1)
            track_start = self._song_ends[track - 1] if track else 0
            track_end = self._song_ends[track] if track < len(self._song_ends) else self._cursor
            self._pcm_span = (PCMSpan(self._audio, max(start, track_start), end, (self._pcm_epoch, track),
                                      frames, track_start, track_end, self.genre.value) if end > start else None)
            self._write_clock(self._pcm_span)
            self._copy_chunk(self.chunk.value, outdata, 0, frames)
            if self._lookahead_chunks:
                lookahead_track = bisect_right(self._song_ends, start)
                lookahead_end = self._song_ends[lookahead_track] if lookahead_track < len(self._song_ends) else self._cursor
                self._publish_lookahead(self._audio, start, lookahead_end)
            self.chunk_id.value[0] += 1

        if self.user_callback.value:
            self.user_callback.value(outdata, frames, time, status)

    def _output_options(self):
        return {'blocksize': int(self.chunk.value.shape[1])}

    def start(self):
        if self._running:
            return
        self._stream = sd.OutputStream(
            callback=self._callback,
            samplerate=int(self.sample_rate.value),
            channels=2,
            dtype="float32",
            **self._output_options(),
        )
        self._stream.start()
        self._running = True

    def stop(self):
        if self._stream is not None:
            self._stream.stop()
            self._stream.close()
            self._stream = None
        self._running = False
        with self._lock:
            self._pcm_epoch += 1
            self._pcm_span = None
        self._write_clock(None)
        self.genre.value = ''
        self.offline.reset()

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
                self.genre.value = self.genre_in.value
                self.enqueue(arr, self.sample_rate_in.value)
                self.start()
            else:
                self.chunk.value[:] = 0
                for _, chunk in self._lookahead_chunks.values():
                    chunk.value[:] = 0
                self.chunk_id.value[0] += 1
            self._last_enqueue_token = token
        if not self.replay:
            self.offline.update(self.pcm_span(), int(self.sample_rate.value))
        return self.chunk
