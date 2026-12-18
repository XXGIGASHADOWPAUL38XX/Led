"""Run stateful PCM inference off the graph and audio threads."""
import logging
from threading import Condition, Thread

import numpy as np


logger = logging.getLogger(__name__)


class PCMInferenceSession:
    def __init__(self, label, rate, output_shape, load):
        self.warning = f'Loading {label} checkpoint…'
        self._condition = Condition()
        self._latest = self._output = None
        self._closed = False
        Thread(target=self._run, args=(label, rate, output_shape, load), name=label, daemon=True).start()

    def update(self, span):
        with self._condition:
            if span is not self._latest:
                if span is None or self._latest is None or span.epoch != self._latest.epoch:
                    self._output = None
                self._latest = span
                self._condition.notify()
            return self._output

    def close(self):
        with self._condition:
            self._closed = True
            self._latest = self._output = None
            self._condition.notify()

    def _run(self, label, rate, shape, load):
        try:
            make_processor, hop = load()
            self.warning = None
            self._process(make_processor, hop, rate, shape)
        except ImportError:
            self.warning = f'Install the optional {label} runtime on the backend.'
        except Exception:
            logger.exception('%s inference failed', label)
            self.warning = f'{label} could not run. See the backend log.'
            with self._condition:
                self._output = None

    def _process(self, make_processor, hop, rate, shape):
        epoch, cursor, seen = None, 0, None
        max_lag = max(hop, rate // 4)
        while True:
            with self._condition:
                self._condition.wait_for(lambda: self._closed or seen is not self._latest)
                if self._closed:
                    return
                seen = span = self._latest
                if span is None:
                    epoch = None
                    continue
                if span.epoch != epoch or span.end < cursor or span.end - cursor > max_lag:
                    self._output = None
                    epoch, cursor = span.epoch, max(span.start, span.end - max_lag)
                    window = np.zeros(shape, dtype=np.float32)
                    processor = None
            if processor is None:
                processor = make_processor()
            blocks = []
            while cursor < span.end and cursor + hop <= span.end:
                end = cursor + hop if hop else span.end
                output = processor(span.audio[cursor:end])
                if output.shape[:-1] != shape[:-1]:
                    raise ValueError(f'Unexpected PCM output shape: {output.shape}.')
                if output.shape[-1]:
                    blocks.append(output)
                cursor = end
                with self._condition:
                    wanted = self._latest
                    if self._closed or wanted is None or wanted.epoch != epoch:
                        epoch = None
                        break
            if blocks and epoch is not None:
                window = np.concatenate((window, *blocks), axis=-1)[..., -shape[-1]:].copy()
                with self._condition:
                    wanted = self._latest
                    if not self._closed and wanted is not None and wanted.epoch == epoch and wanted.end - cursor <= max_lag:
                        self._output = window


class PCMReplay:
    """Process ordered PCM for an isolated graph evaluating future frames."""

    def __init__(self, _label, _rate, shape, load, *, cache_frames=0):
        self.shape = shape
        self.load = load
        self.make_processor = None
        self.processor = None
        self.span = None
        self.output = None
        self.warning = None
        self.cache_frames = cache_frames
        self.frames = {}

    def update(self, span):
        if not self.cache_frames or span is None:
            return self._update(span)
        if self.span is None or self.span.epoch != span.epoch:
            self.frames.clear()
        if span.frame in self.frames:
            return self.frames[span.frame]
        if self.span is not None and self.span.epoch == span.epoch and span.frame < self.span.frame:
            return None
        first = self.span.frame + 1 if self.span is not None and self.span.epoch == span.epoch else span.frame
        for frame in range(first, span.frame + 1):
            self.frames[frame] = self._update(span.at_frame(frame))
        while len(self.frames) > self.cache_frames:
            del self.frames[next(iter(self.frames))]
        return self.frames[span.frame]

    def _update(self, span):
        if span is self.span:
            return self.output
        if span is None:
            self.span = self.output = None
            return None
        if self.make_processor is None:
            self.make_processor, self.hop = self.load()
        if self.span is None or self.span.epoch != span.epoch or span.end < self.cursor:
            self.processor = self.make_processor()
            self.cursor = span.start
            self.output = None
        self.span = span
        blocks = []
        while self.cursor < span.end:
            end = self.cursor + self.hop if self.hop else span.end
            if end > span.end:
                break
            block = self.processor(span.audio[self.cursor:end])
            if block.shape[:-1] != self.shape[:-1]:
                raise ValueError(f'Unexpected PCM output shape: {block.shape}.')
            if block.shape[-1]:
                blocks.append(block)
            self.cursor = end
        if blocks:
            previous = np.zeros(self.shape, dtype=np.float32) if self.output is None else self.output
            self.output = np.concatenate((previous, *blocks), axis=-1)[..., -self.shape[-1]:].copy()
        return self.output

    def close(self):
        self.make_processor = self.processor = self.span = self.output = None
        self.frames.clear()
