from backend.components.elements.parameters import DataElement
import numpy as np

from backend.pipelines.pipeline import AudioPipeline
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.nodes.shared.frame_metrics import mono_zero_crossing_count
from backend.overrides.CNode import CNode

class SinPeriodicityNode(CNode, AudioPipeline):
    """
    Calculates the periodicity of sinusoidal waveform coming from buffer.
    """

    nodeName = "SinPeriodicity"
    ui = {
        "title": "Sin Periodicity",
        "description": "Analyze sinusoidal periodicity from an audio buffer.",
        "category": "features",
        "fields": [{"name": "buffer_data", "control": "port"}],
        "views": [{"kind": "meter", "data": "data", "label": "Periodicity", "open": True}],
    }

    def __init__(self, buffer_data=np.zeros((2, 0)), alias: str | None = None) -> None:
        terminals = {
            "buffer_data": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)
        self.buffer_data = DataElement(self, 'buffer_data', ElementValue(buffer_data))
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(1)))

    def c_update(self):
        self.data.value[...] = mono_zero_crossing_count(self.buffer_data.value)
