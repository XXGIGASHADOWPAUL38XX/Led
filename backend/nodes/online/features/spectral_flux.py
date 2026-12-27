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
            "amplitudes": {"io": "in", "adaptiveShape": True, "acceptsEmpty": True},
            "data": {"io": "out"},
            "frame_clock": {"io": "in"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)
        self.amplitudes = DataElement(self, 'amplitudes', ElementValue(amplitudes))
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(1)))
        self.frame_clock = DataElement(self, 'frame_clock', frame_clock)
        self.last_frame = None
        self.spectrum_shape = np.shape(self.amplitudes.value)
        self.previous = np.zeros(np.size(self.amplitudes.value))

    def c_update(self):
        spectrum = np.asarray(self.amplitudes.value, dtype=float)
        amplitudes = spectrum.reshape(-1)
        clock = self.frame_clock.value
        if clock is not None:
            stamp = tuple(clock[:3])
            if stamp == self.last_frame:
                return
            reset = self.last_frame is None or stamp[:2] != self.last_frame[:2]
            self.last_frame = stamp
            if reset or stamp[2] < 0:
                self.spectrum_shape = spectrum.shape
                self.previous = amplitudes.copy()
                self._reset_flux()
                return
        if self.spectrum_shape != spectrum.shape:
            self.spectrum_shape = spectrum.shape
            self.previous = np.zeros_like(amplitudes)
            self._reset_flux()
        if amplitudes.size == 0:
            self.data.value[...] = 0.0
            return
        self.data.value[0] = self._level(float(spectral_flux(amplitudes, self.previous)))
        self.previous[:] = amplitudes

    def _reset_flux(self):
        self.data.value[0] = 0

    def _level(self, flux):
        return flux
