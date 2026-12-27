import numpy as np

from backend.updatable.updatable import AudioUpdatable
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.overrides.point_count_node import PointCountNode

class AvgFrequenciesNode(PointCountNode, AudioUpdatable):
    """Compute the amplitude-weighted average frequency.

    Inputs `input_frequencies` (Hz) and `input_amplitudes` are matching vectors.
    Output `data` is a one-element array in Hz each audio update, using a
    small denominator epsilon so silent spectra produce zero."""

    nodeName = "AvgFrequencies"
    output_shapes = {'data': (1,)}
    ui = {
        "title": "Average Frequency",
        "description": "Compute the amplitude-weighted average frequency.",
        "category": "amplitudes",
        "fields": [
            {"name": "number_points", "control": "slider", "label": "Input length", "rebuild": True},
            {"name": "input_frequencies", "control": "port"},
            {"name": "input_amplitudes", "control": "port"},
        ],
        "views": [{"kind": "meter", "data": "data", "label": "Average frequency", "unit": "Hz", "open": True}],
    }

    def __init__(
        self,
        input_frequencies: np.ndarray | None = None,
        input_amplitudes: np.ndarray | None = None,
        alias: str | None = None,
        number_points: int | None = None,
    ) -> None:
        terminals = {
            "input_frequencies": {"io": "in"},
            "input_amplitudes": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)

        self.init_points(number_points, input_frequencies=(input_frequencies, ()), input_amplitudes=(input_amplitudes, ()))
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(1)))

    def resize_points(self):
        """The weighted average always produces one value."""

    def c_update(self):
        self.data.value[...] = np.sum(
            (self.input_amplitudes.value * self.input_frequencies.value)
            / np.sum(self.input_amplitudes.value + 1e-12)
        )
