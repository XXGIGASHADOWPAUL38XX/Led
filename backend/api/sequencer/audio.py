from collections import OrderedDict
from dataclasses import dataclass
import logging
from math import gcd
from threading import Event, Thread
import numpy as np
import sounddevice as sd
from scipy.signal import resample_poly

logger = logging.getLogger(__name__)
PLAYBACK_BUFFER_SECONDS = 0.04
WRITE_BLOCK_SECONDS = 0.02


@dataclass(frozen=True)
class PCMMonitor:
    audio: np.ndarray
    rate: int

    def read(self, output, first, rate):
        if rate == self.rate:
            samples = self.audio[first:first + len(output)]
            output[:len(samples)] = samples
            output[len(samples):] = 0
        else:
            positions = (first + np.arange(len(output))) * (self.rate / rate)
            start = min(int(positions[0]), len(self.audio) - 1)
            stop = min(int(positions[-1]) + 2, len(self.audio))
            samples = self.audio[start:stop]
            for channel in range(samples.shape[1]):
                output[:, channel] = np.interp(positions - start, np.arange(len(samples)), samples[:, channel], right=0)
        return True


class ShowAudioOutput:
    """Feed the native output buffer from a worker; analysis reads the original PCM."""

    def __init__(self):
        self.volume = 1.0
        self.error = ''
        self.monitor = None
        self._stop = Event()
        self._writer = None

    def stop(self):
        if self._writer is not None:
            self._stop.set()
            self._writer.join()
            self._writer = None

    def close(self):
        self.stop()

    def play(self, source, position):
        self.stop()
        self.error = ''
        rate = source.rate
        settings = {'channels': 2, 'dtype': 'float32'}
        try:
            sd.check_output_settings(samplerate=rate, **settings)
        except sd.PortAudioError:
            device_rate = int(sd.query_devices(kind='output')['default_samplerate'])
            if device_rate == rate:
                raise
            sd.check_output_settings(samplerate=device_rate, **settings)
            logger.info('Audio device requires %d Hz for %d Hz source PCM', device_rate, rate)
            rate = device_rate
        start = int(position * rate)
        audio = np.ascontiguousarray(source.at_rate(rate)[start:], dtype=np.float32)
        if not len(audio):
            return 0.0
        stream = sd.OutputStream(samplerate=rate, latency=PLAYBACK_BUFFER_SECONDS, **settings)
        try:
            stream.start()
            latency = stream.latency
            self._stop.clear()
            writer = Thread(target=self._write, args=(stream, audio, rate, start), name='show-audio', daemon=True)
            writer.start()
            self._writer = writer
        except BaseException:
            stream.close()
            raise
        return latency

    def _write(self, stream, audio, rate, start=0):
        size = round(rate * WRITE_BLOCK_SECONDS)
        pcm = np.empty((size, 2), dtype=np.float32)
        underruns = 0
        try:
            for offset in range(0, len(audio), size):
                if self._stop.is_set():
                    break
                samples = audio[offset:offset + size]
                chunk = pcm[:len(samples)]
                monitor = self.monitor
                if monitor is None:
                    np.multiply(samples, self.volume, out=chunk)
                elif monitor.read(chunk, start + offset, rate):
                    np.multiply(chunk, self.volume, out=chunk)
                else:
                    chunk.fill(0)
                underruns += stream.write(chunk)
            if self._stop.is_set():
                stream.abort()
            else:
                stream.stop()
        except sd.PortAudioError as error:
            self.error = f'Audio output interrupted: {error}'
            logger.warning('%s', self.error)
        finally:
            stream.close()
            if underruns:
                logger.warning('Sequencer audio underruns: %d', underruns)


class PCMSource:
    """Share correctly resampled PCM between the audio device and all room analyzers."""
    def __init__(self, audio, rate, genre='', track_id=''):
        self.audio = audio
        self.rate = int(rate)
        self.genre = genre
        self.track_id = track_id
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
