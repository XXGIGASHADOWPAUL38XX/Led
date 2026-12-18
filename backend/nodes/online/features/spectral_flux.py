from backend.components.elements.parameters import DataElement
import numpy as np

from backend.pipelines.pipeline import AudioPipeline
from config import FREQ_BINS
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.nodes.shared.frame_metrics import spectral_flux
from backend.overrides.CNode import CNode

class SpectralFluxNode(CNode, AudioPipeline):
    """Measure positive spectrum change for transient detection.

    Input `amplitudes` is a spectrum vector. Output `data` is a nonnegative
    one-element array of mean positive change since the previous audio
    update. Keeps the previous spectrum, initially zero."""

    nodeName = "SpectralFlux"
    input_shapes = {"frame_clock": (4,)}
    ui = {
        "title": "Spectral Flux",
        "description": "Measure positive spectrum change for transient detection.",
        "category": "features",
        "fields": [{"name": "amplitudes", "control": "port"}, {"name": "frame_clock", "control": "port"}],
        "views": [{"kind": "meter", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(self, amplitudes=np.zeros(FREQ_BINS), alias: str | None = None, frame_clock=None) -> None:
        terminals = {
            "amplitudes": {"io": "in"},
            "data": {"io": "out"},
            "frame_clock": {"io": "in"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)
        self.amplitudes = DataElement(self, 'amplitudes', ElementValue(amplitudes))
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(1)))
        self.frame_clock = DataElement(self, 'frame_clock', frame_clock)
        self.last_frame = None
        self.previous = np.zeros_like(np.asarray(self.amplitudes.value, dtype=float).reshape(-1))

    def c_update(self):
        clock = self.frame_clock.value
        if clock is not None:
            stamp = tuple(clock[:3])
            if stamp == self.last_frame:
                return
            reset = self.last_frame is None or stamp[:2] != self.last_frame[:2]
            self.last_frame = stamp
            if reset or stamp[2] < 0:
                self.previous = np.asarray(self.amplitudes.value).reshape(-1).copy()
                self._reset_flux()
                return
        amplitudes = np.asarray(self.amplitudes.value, dtype=float).reshape(-1)
        if amplitudes.size == 0:
            self.data.value[...] = 0.0
            return
        if self.previous.size != amplitudes.size:
            self.previous = np.zeros_like(amplitudes)
        self.data.value[0] = self._level(float(spectral_flux(amplitudes, self.previous)))
        self.previous[:] = amplitudes

    def _reset_flux(self):
        self.data.value[0] = 0

    def _level(self, flux):
        return flux
