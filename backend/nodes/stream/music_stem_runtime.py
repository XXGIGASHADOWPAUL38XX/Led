"""Shared background separation for decoded playlist audio."""
from collections import OrderedDict
from dataclasses import dataclass
from concurrent.futures import ThreadPoolExecutor
from functools import cache
import logging
from weakref import WeakKeyDictionary, WeakValueDictionary

import numpy as np


RATE = 44100
STEMS = ('drums', 'bass', 'other', 'vocals')
CHUNK = 4 * RATE
CONTEXT = RATE
CACHE_CHUNKS = 8
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='music-stems')
_tracks = WeakKeyDictionary()
_shared_tracks = WeakValueDictionary()
logger = logging.getLogger(__name__)


@cache
def model():
    from torchaudio.pipelines import HDEMUCS_HIGH_MUSDB_PLUS

    separator = HDEMUCS_HIGH_MUSDB_PLUS.get_model()
    if tuple(separator.sources) != STEMS or HDEMUCS_HIGH_MUSDB_PLUS.sample_rate != RATE:
        raise ValueError('Unexpected TorchAudio separator output layout')
    return separator


def separate_chunk(audio, index):
    import torch

    first = index * CHUNK
    last = min(len(audio), first + CHUNK)
    start, end = max(0, first - CONTEXT), min(len(audio), last + CONTEXT)
    wave = torch.from_numpy(np.ascontiguousarray(audio[start:end].T)).unsqueeze(0)
    with torch.inference_mode():
        estimates = model()(wave)[0]
    return estimates[..., first - start:last - start].contiguous().numpy().copy()


class TrackStems:
    def __init__(self, audio):
        self.audio = audio
        self.chunks = OrderedDict()
        self.pending = None
        self.warning = None
        self.error = None
        self._snapshot = None

    def prepare(self, first, last):
        if self.pending is not None and self.pending[1].done():
            index, future = self.pending
            self.pending = None
            try:
                self.chunks[index] = future.result()
                self.chunks.move_to_end(index)
                while len(self.chunks) > CACHE_CHUNKS:
                    self.chunks.popitem(last=False)
                self._snapshot = None
            except ImportError:
                self.error = 'Install TorchAudio in the backend environment to use Music Stems.'
            except Exception:
                logger.exception('Could not separate playlist audio')
                self.error = 'Music stem separation failed. Check the backend log and reload the graph.'
        if self.error:
            self.warning = self.error
            return False
        end = min(last, len(self.audio))
        if end <= first:
            self.warning = None
            return True
        first_chunk, last_chunk = max(0, first) // CHUNK, (end - 1) // CHUNK
        missing = [index for index in range(first_chunk, last_chunk + 1) if index not in self.chunks]
        for index in range(first_chunk, last_chunk + 1):
            if index in self.chunks:
                self.chunks.move_to_end(index)
        next_chunk = missing[0] if missing else last_chunk + 1
        if self.pending is None and next_chunk * CHUNK < len(self.audio) and next_chunk not in self.chunks:
            self.pending = (next_chunk, _executor.submit(separate_chunk, self.audio, next_chunk))
        self.warning = 'Preparing drums, bass, vocals, and other…' if missing else None
        return not missing

    def snapshot(self):
        if self._snapshot is None:
            self._snapshot = StemSnapshot(len(self.audio), dict(self.chunks))
        return self._snapshot

    def copy(self, output, first, last):
        return copy_stems(self.chunks, len(self.audio), output, first, last)


@dataclass(frozen=True)
class StemSnapshot:
    length: int
    chunks: dict

    def copy(self, output, first, last, stem=None):
        return copy_stems(self.chunks, self.length, output, first, last, stem)


@dataclass(frozen=True)
class StemMonitor:
    snapshot: StemSnapshot
    stem: int
    ready: bool

    def read(self, output, first, rate):
        if rate == RATE:
            output.fill(0)
            return self.snapshot.copy(output.T, first, first + len(output), self.stem)
        # Interpolate at absolute sample positions so device-rate blocks join without drift.
        positions = (first + np.arange(len(output), dtype=float)) * RATE / rate
        start = int(positions[0])
        last = int(positions[-1]) + 2
        samples = np.zeros((2, last - start), dtype=np.float32)
        if not self.snapshot.copy(samples, start, last, self.stem):
            return False
        for channel in range(2):
            output[:, channel] = np.interp(positions - start, np.arange(last - start), samples[channel])
        return True


def copy_stems(chunks, length, output, first, last, stem=None):
    start = max(0, first)
    stop = min(last, length)
    while start < stop:
        index, offset = divmod(start, CHUNK)
        count = min(stop - start, CHUNK - offset)
        if index not in chunks:
            return False
        block = chunks[index]
        if stem is not None:
            block = block[stem]
        output[..., start - first:start - first + count] = block[..., offset:offset + count]
        start += count
    return True

def track_stems(player, audio):
    root = player.replay_source or player
    current = _tracks.get(root)
    if current is None or current.audio is not audio:
        current = _shared_tracks.get(id(audio))
        if current is None:
            current = _shared_tracks[id(audio)] = TrackStems(audio)
        _tracks[root] = current
    return current
