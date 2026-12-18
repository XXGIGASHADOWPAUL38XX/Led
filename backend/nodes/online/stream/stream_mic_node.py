from backend.components.elements.parameters import Parameter, DataElement, ReferenceElement
from typing import Callable

from backend.updatable.updatable import AudioUpdatable
from backend.components.elements.element_value import ElementValue
from backend.overrides.CNode import CNode

import numpy as np
import sounddevice as sd

from config import SAMPLE_RATE, CHUNK_SIZE

class StreamMicNode(CNode, AudioUpdatable):
    """Capture mono microphone blocks for audio processing.

    Output `chunk` is a 1D array of chunk_size samples, written by the device
    callback. Configure `sample_rate`, `chunk_size`, and optional
    `user_callback`; call `start()` to capture and `stop()` to release the
    device. Changing chunk size restarts an active stream."""

    workspace_side = 'left'
    nodeName = "StreamMic"
    ui = {
        "title": "Stream Mic",
        "description": "Capture mono microphone blocks for audio processing.",
        "category": "stream",
        "fields": [
            {"name": "user_callback", "control": "managed"},
            {"name": "sample_rate", "control": "slider", "unit": "Hz", "rebuild": True},
            {"name": "chunk_size", "control": "slider", "rebuild": True},
        ],
        "views": [{"kind": "history", "data": "chunk", "label": "Chunk", "open": False}],
        "actions": ["start", "stop"],
    }

    def __init__(
        self,
        user_callback: Callable[[np.ndarray, int, object, object], None] | None = None,
        sample_rate: int = SAMPLE_RATE,
        chunk_size: int = CHUNK_SIZE,

    ) -> None:
        terminals = {"chunk": {"io": "out"}}
        super().__init__(self.nodeName, terminals)

        self.user_callback = ReferenceElement(self, "user_callback", user_callback)
        self.sample_rate = Parameter(self, 'sample_rate', sample_rate, minimum=8000, maximum=192000, integer=True)
        self.chunk_size = Parameter(self, 'chunk_size', chunk_size, minimum=16, maximum=65536, integer=True)
        self.chunk_size.valueChanged.connect(self.on_chunk_size_changed)
        self.chunk = DataElement(self, 'Chunk', ElementValue(np.zeros(chunk_size)))
        self.sd_stream_mic = None
        self._chunk_size_proxy = None
        self._chunk_size_proxy_pending = False

    def callback(self, indata, frames, time, status):
        self.chunk.value[:] = indata.flatten()
        if self.user_callback.value is not None:
            self.user_callback.value(indata, frames, time, status)

    def start(self):
        if self.sd_stream_mic is not None:
            return
        self.sd_stream_mic = sd.InputStream(
            callback=self.callback,
            channels=1,
            samplerate=self.sample_rate.value,
            blocksize=int(self.chunk_size.value)
        )

        self.sd_stream_mic.start()

    def stop(self):
        if self.sd_stream_mic is not None:
            self.sd_stream_mic.stop()
            self.sd_stream_mic.close()
            self.sd_stream_mic = None

    def on_chunk_size_changed(self, *_args):
        new_chunk_size = int(self.chunk_size.value)
        if self.chunk.value.shape[0] != new_chunk_size:
            self.chunk.value = np.zeros(new_chunk_size)

        if self.sd_stream_mic is not None:
            self.stop()
            self.start()
