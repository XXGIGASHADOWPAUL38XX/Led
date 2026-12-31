"""Find the strongest spectral increases relative to each section."""
import numpy as np

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.offline.segment_array import segment_boundaries
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class SectionSpectralContrast(CNode, AudioUpdatable):
    nodeName = 'OfflineSectionSpectralContrast'
    map_compatible = False
    playback_sources = dict.fromkeys(('data', 'difference'), 'profiles')
    input_shapes = dict.fromkeys(('frame_ms', 'origin_ms', 'section_frame_ms'), (1,))
    ui = {
        'title': 'Section Spectral Contrast',
        'description': 'Keep the strongest bins above the section’s mean spectrum in each window.',
        'category': 'features',
        'fields': [
            {'name': 'profiles', 'control': 'port', 'label': 'Window spectra'},
            {'name': 'section_starts', 'control': 'port', 'label': 'Section starts'},
            {'name': 'section_frame_ms', 'control': 'port', 'label': 'Section index step', 'unit': 'ms'},
            {'name': 'frame_ms', 'control': 'port', 'label': 'Window duration', 'unit': 'ms'},
            {'name': 'origin_ms', 'control': 'port', 'label': 'Window origin', 'unit': 'ms'},
            {'name': 'bin_count', 'control': 'slider', 'label': 'Bins to keep', 'step': 1},
        ],
        'views': [
            {'kind': 'bars', 'data': 'data', 'label': 'Strongest increases', 'frameAxis': 0},
            {'kind': 'bars', 'data': 'difference', 'label': 'Difference from section mean', 'frameAxis': 0},
        ],
    }

    def __init__(self, profiles=None, section_starts=None, section_frame_ms=None, frame_ms=None, origin_ms=None,
                 bin_count=20, alias=None):
        super().__init__(self.nodeName, {
            'profiles': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'section_starts': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'section_frame_ms': {'io': 'in'}, 'frame_ms': {'io': 'in'}, 'origin_ms': {'io': 'in'},
            'data': {'io': 'out'}, 'difference': {'io': 'out'},
        }, alias=alias)
        self.profiles = DataElement(self, 'profiles', np.zeros((1, 1)) if profiles is None else profiles)
        self.section_starts = DataElement(self, 'section_starts', np.empty(0) if section_starts is None else section_starts)
        self.section_frame_ms = DataElement(self, 'section_frame_ms', np.ones(1) if section_frame_ms is None else section_frame_ms)
        self.frame_ms = DataElement(self, 'frame_ms', np.ones(1) if frame_ms is None else frame_ms)
        self.origin_ms = DataElement(self, 'origin_ms', np.zeros(1) if origin_ms is None else origin_ms)
        self.bin_count = Parameter(self, 'bin_count', bin_count, minimum=1, maximum=4096, integer=True)
        self.data = DataElement(self, 'data', np.zeros_like(self.profiles.value, dtype=np.float32))
        self.difference = DataElement(self, 'difference', np.zeros_like(self.profiles.value, dtype=np.float32))

    def c_update(self):
        rows = np.asarray(self.profiles.value)
        starts = np.asarray(self.section_starts.value)
        frame_ms, origin_ms, section_frame_ms = (np.asarray(field.value).item()
                                                 for field in (self.frame_ms, self.origin_ms, self.section_frame_ms))
        if rows.ndim != 2 or not rows.shape[1] or not np.isfinite(rows).all():
            raise ValueError('Section Spectral Contrast needs finite window spectra')
        if starts.ndim != 1 or not np.isfinite(starts).all() or np.any(starts < 0):
            raise ValueError('Section starts must be a finite vector of nonnegative indexes')
        if not np.isfinite([frame_ms, origin_ms, section_frame_ms]).all() or min(frame_ms, section_frame_ms) <= 0:
            raise ValueError('Section Spectral Contrast needs finite timing and positive frame durations')
        midpoints = origin_ms + (np.arange(len(rows)) + 0.5) * frame_ms
        cuts = np.unique(np.searchsorted(midpoints, starts * section_frame_ms))
        boundaries = segment_boundaries(cuts, len(rows))
        difference = np.empty(rows.shape, dtype=np.float32)
        for start, end in zip(boundaries[:-1], boundaries[1:]):
            segment = rows[start:end]
            np.subtract(segment, segment.mean(axis=0, dtype=np.float64), out=difference[start:end])
        keep = min(int(self.bin_count.value), rows.shape[1])
        peaks = np.argpartition(difference, -keep, axis=1)[:, -keep:]
        increases = np.maximum(0, np.take_along_axis(difference, peaks, axis=1))
        selected = np.zeros_like(difference)
        np.put_along_axis(selected, peaks, increases, axis=1)
        self.difference.value = difference
        self.data.value = selected
