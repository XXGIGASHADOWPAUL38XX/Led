from backend.components.elements.parameters import DataElement
import numpy as np

from backend.pipelines.pipeline import AudioPipeline
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.overrides.CNode import CNode

class MidSideEnergyNode(CNode, AudioPipeline):
    """Measure stereo center energy and stereo width.

    Input `buffer_data` has shape (2, samples), channels first. Mid and side
    waveforms each have shape (1, samples). Energy and ratios are one-element
    arrays, with `data` holding both energies."""

    nodeName = "MidSideEnergy"
    ui = {
        "title": "Mid Side Energy",
        "description": "Measure stereo center energy and stereo width.",
        "category": "features",
        "fields": [{"name": "buffer_data", "control": "port"}],
        "views": [
            {"kind": "meter", "data": "mid_energy", "label": "Mid energy", "open": False},
            {"kind": "meter", "data": "side_energy", "label": "Side energy", "open": False},
            {"kind": "meter", "data": "mid_ratio", "label": "Mid ratio", "open": False},
            {"kind": "meter", "data": "stereo_width", "label": "Stereo width", "open": False},
            {"kind": "bars", "data": "mid_audio", "label": "Mid audio", "open": False},
            {"kind": "bars", "data": "side_audio", "label": "Side audio", "open": False},
            {
                "kind": "meter",
                "data": "data",
                "label": "Mid / Side energy",
                "open": True,
                "series": ["Mid", "Side"],
            },
        ],
    }
    input_shapes = {"buffer_data": (2, 0)}

    def __init__(self, buffer_data=np.zeros((2, 0)), alias: str | None = None) -> None:
        terminals = {
            "buffer_data": {"io": "in"},
            "mid_energy": {"io": "out"},
            "side_energy": {"io": "out"},
            "mid_ratio": {"io": "out"},
            "stereo_width": {"io": "out"},
            "mid_audio": {"io": "out"},
            "side_audio": {"io": "out"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)
        self.buffer_data = DataElement(self, 'buffer_data', ElementValue(buffer_data))
        self.mid_energy = DataElement(self, 'mid_energy', ElementValue(np.zeros(1)))
        self.side_energy = DataElement(self, 'side_energy', ElementValue(np.zeros(1)))
        self.mid_ratio = DataElement(self, 'mid_ratio', ElementValue(np.zeros(1)))
        self.stereo_width = DataElement(self, 'stereo_width', np.zeros(1))
        self.mid_audio = DataElement(self, 'mid_audio', np.empty((1, 0)))
        self.side_audio = DataElement(self, 'side_audio', np.empty((1, 0)))
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(2)))
        self.validate_parameters({})
        self.c_update()

    @staticmethod
    def migrate_parameters(parameters):
        return {name: value for name, value in parameters.items() if name != "length"}

    def validate_parameters(self, changes):
        data = np.asarray(changes.get("buffer_data", self.buffer_data.value))
        if data.ndim != 2 or data.shape[0] != 2:
            raise ValueError("Mid/Side Energy requires a stereo buffer shaped (2, samples)")

    def c_update(self):
        data = np.asarray(self.buffer_data.value, dtype=float)
        left, right = data
        shape = (1, left.size)
        if self.mid_audio.value.shape != shape:
            self.mid_audio.value = np.empty(shape)
            self.side_audio.value = np.empty(shape)
        mid, side = self.mid_audio.value, self.side_audio.value
        mid[0] = (left + right) * 0.5
        side[0] = (left - right) * 0.5
        mid_energy = np.mean(mid ** 2) if mid.size else 0.0
        side_energy = np.mean(side ** 2) if side.size else 0.0
        total = mid_energy + side_energy
        self.mid_energy.value[0] = mid_energy
        self.side_energy.value[0] = side_energy
        self.mid_ratio.value[0] = mid_energy / total if total else 0.0
        self.stereo_width.value[0] = side_energy / (total + 1e-12)
        self.data.value[:] = [mid_energy, side_energy]
