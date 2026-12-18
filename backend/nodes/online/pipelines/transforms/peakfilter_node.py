from backend.components.elements.parameters import Parameter, DataElement
import numpy as np

from backend.updatable.updatable import AudioUpdatable
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.nodes.shared.array_ops import peak_filter
from backend.overrides.CNode import CNode

class PeakFilterNode(CNode, AudioUpdatable):
    """Keep only the strongest local peaks in a vector.

    Input `input_value` produces same-shaped output `data` each audio update.
    Configure nonnegative `peaks_to_keep`; values below an adjacent sample
    and all but the largest remaining peaks become zero."""

    nodeName = "PeakFilter"
    ui = {
        "title": "Peak Filter",
        "description": "Keep only the strongest local peaks in a vector.",
        "category": "transforms",
        "fields": [{"name": "input_value", "control": "port"}, {"name": "peaks_to_keep", "control": "slider"}],
        "views": [{"kind": "bars", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
        self,
        input_value: np.ndarray = np.zeros(0),
        peaks_to_keep: int = 20,
        alias: str | None = None,
    ) -> None:
        terminals = {
            "input_value": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)

        self.input_value = DataElement(self, 'input_value', ElementValue(input_value))
        self.peaks_to_keep = Parameter(self, 'peaks_to_keep', peaks_to_keep, minimum=1, maximum=4096, integer=True)
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros_like(self.input_value.value)))

    def c_update(self):
        self.data.value = peak_filter(self.input_value.value, peaks=int(self.peaks_to_keep.value))
