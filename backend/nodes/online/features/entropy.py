from backend.components.elements.parameters import DataElement
import numpy as np

from backend.pipelines.pipeline import AudioPipeline
from config import FREQ_BINS
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.overrides.CNode import CNode
from backend.nodes.shared.frame_metrics import entropy

class EntropyNode(CNode, AudioPipeline):
    """Measure how evenly spectral amplitude is distributed.

    Input `amplitudes` is a spectrum vector. Output `data` is a one-element
    array of normalized spectral entropy, approximately [0, 1], each audio
    update. Negative amplitudes are ignored; silence gives zero."""

    nodeName = "Entropy"
    ui = {
        "title": "Entropy",
        "description": "Measure how evenly spectral amplitude is distributed.",
        "category": "features",
        "fields": [{"name": "amplitudes", "control": "port"}],
        "views": [{"kind": "meter", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(self, amplitudes=np.zeros(FREQ_BINS), alias: str | None = None) -> None:
        terminals = {
            "amplitudes": {"io": "in", "adaptiveShape": True, "acceptsEmpty": True},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)
        self.amplitudes = DataElement(self, 'amplitudes', ElementValue(amplitudes))
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(1)))

    def c_update(self):
        self.data.value[...] = entropy(np.asarray(self.amplitudes.value, dtype=float).reshape(-1))
