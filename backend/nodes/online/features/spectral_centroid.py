from backend.components.elements.parameters import Parameter, validate_shape
import numpy as np

from backend.pipelines.pipeline import AudioPipeline
from config import FREQ_BINS
from backend.components.elements import AnalysableElement
from backend.components.elements.element_value import ElementValue
from backend.overrides.paired_array_node import PairedArrayNode
from backend.nodes.shared.frame_metrics import spectral_centroid

class SpectralCentroidNode(PairedArrayNode, AudioPipeline):
    """Measure spectral brightness as an amplitude-weighted frequency.

    Inputs `amplitudes` and `frequencies` are matching spectrum vectors.
    Output `data` is a one-element array in Hz each audio update; negative
    amplitudes are ignored and silent or empty input gives zero."""

    nodeName = "SpectralCentroid"
    ui = {
        "title": "Spectral Centroid",
        "description": "Measure spectral brightness as an amplitude-weighted frequency.",
        "category": "features",
        "fields": [{"name": "amplitudes", "control": "port"}, {"name": "frequencies", "control": "port"}],
        "views": [{"kind": "meter", "data": "data", "label": "Data", "open": True}],
    }

    def __init__(
        self,
        amplitudes=None,
        frequencies=None,
        alias: str | None = None,
        shape=None,
    ) -> None:
        terminals = {
            "amplitudes": {"io": "in"},
            "frequencies": {"io": "in"},
            "data": {"io": "out"},
        }
        super().__init__(self.nodeName, terminals, alias=alias)
        expected = (FREQ_BINS,) if shape is None else validate_shape(shape)
        self.amplitudes, self.frequencies = self.init_pair(
            ('amplitudes', amplitudes), ('frequencies', frequencies), expected)
        inferred = self.pair_shape(self.amplitudes, self.frequencies)
        if shape is not None and inferred != expected:
            raise ValueError(f'Spectral Centroid expects shape {expected}, received {inferred}')
        self.shape = Parameter(self, 'shape', inferred, minimum=1, maximum=65536, integer=True)
        self.bind_size('shape', amplitudes=None, frequencies=None)
        self.data = AnalysableElement(self, "data", ElementValue(np.zeros(1)))

    @staticmethod
    def resolve_pair_shape(left, right):
        if left != right or len(left) != 1 or not left[0]:
            raise ValueError(f'Spectral Centroid requires matching nonempty vectors, received {left} and {right}')
        return left

    def c_update(self):
        self.pair_shape(self.amplitudes, self.frequencies)
        self.data.value[...] = spectral_centroid(
            np.asarray(self.amplitudes.value, dtype=float),
            np.asarray(self.frequencies.value, dtype=float),
        )
