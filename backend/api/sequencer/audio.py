from collections import OrderedDict
from math import gcd
import numpy as np
from scipy.signal import resample_poly
from backend.nodes.stream.stream_player_node import StreamPlayerNode
from backend.registry.catalog import preview_nodes

class ShowAudioOutput(StreamPlayerNode):
    """One audio device for the show; analysis always receives the unscaled signal."""
    def __init__(self):
        with preview_nodes():
            super().__init__(alias='sequencer-output')
        self.volume = 1.0

    def _callback(self, outdata, frames, time, status):
        super()._callback(outdata, frames, time, status)
        outdata *= self.volume

    def play(self, audio, rate, position):
        self.stop()
        with self._lock:
            self._audio = np.zeros((0, 2), dtype=np.float32)
            self._song_ends = []
            self._cursor = 0
        remaining = audio[int(position * rate):]
        if len(remaining):
            self.enqueue(remaining, rate)
            self.start()


class PCMSource:
    """Share correctly resampled PCM between the audio device and all room analyzers."""
    def __init__(self, audio, rate):
        self.audio = audio
        self.rate = int(rate)
        self.resampled = OrderedDict()

    def at_rate(self, rate):
        if rate == self.rate:
            return self.audio
        if rate not in self.resampled:
            factor = gcd(rate, self.rate)
            self.resampled[rate] = resample_poly(self.audio, rate // factor, self.rate // factor, axis=0).astype(np.float32) if len(self.audio) else self.audio
            if len(self.resampled) > 2:
                self.resampled.popitem(last=False)
        self.resampled.move_to_end(rate)
        return self.resampled[rate]

    def block(self, position, rate, size):
        audio = self.at_rate(rate)
        start = int(position * rate)
        samples = audio[start:start + size]
        block = np.zeros((size, 2), dtype=np.float32)
        block[:len(samples)] = samples
        return block
