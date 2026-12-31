"""Editable analysis settings shared by the debug script and Streamlit."""
from dataclasses import dataclass, field
from pathlib import Path

from config import MAX_FREQUENCY, MIN_FREQUENCY


def setting(default, label, *, minimum=None, maximum=None, choices=()):
    return field(default=default, metadata=dict(label=label, minimum=minimum, maximum=maximum, choices=choices))


@dataclass(frozen=True)
class SpectrumSettings:
    start: float = 35.
    end: float = 57.
    sample_rate: int = 44_100
    fft_size: int = 4096
    hop_ms: float = 10.
    band_count: int = 100
    min_frequency: float = float(MIN_FREQUENCY)
    max_frequency: float = float(MAX_FREQUENCY)
    frames_per_group: int = setting(1, 'FFT frames per group', minimum=1)
    weighting: float = setting(.4, 'Frequency weighting')
    power: float = setting(.2, 'Spectrogram power', minimum=.001)
    cache: str = str(Path.home() / '.cache/led/playlist-audio')
    track: str = '71ce90dca4935833173e09251a43c2e002200ef86d84c1b53e1e05499ff8142c.flac'

    @property
    def hop(self):
        return max(1, round(self.sample_rate * self.hop_ms / 1000))

    @property
    def frame_step(self):
        return self.frames_per_group * self.hop / self.sample_rate


@dataclass(frozen=True)
class RidgeSettings:
    min_curve_length: float = setting(4., 'Minimum curve length', minimum=0)
    transient_sigma: float = setting(10., 'Transient background (frames)', minimum=.001)
    transient_quantile: float = setting(.7, 'Transient quantile', minimum=0, maximum=1)
    ridge_sigma: float = setting(2., 'Ridge background (bins)', minimum=.001)
    ridge_ratio: float = setting(1., 'Ridge to background ratio', minimum=0)
    ridge_quantile: float = setting(.9, 'Sustained-ridge quantile', minimum=0, maximum=1)
    sustained_frames: int = setting(5, 'Minimum sustained frames', minimum=1)
    minimum_level: float = setting(.3, 'Minimum fraction of peak level', minimum=0, maximum=1)
    connectivity: int = setting(4, 'Region connectivity', choices=(4, 8))


@dataclass(frozen=True)
class GroupSettings:
    min_cluster_size: int = setting(4, 'Minimum curves per group', minimum=2)
    feature_tolerance: float = setting(.3, 'Per-feature tolerance', minimum=0, maximum=1)
    min_overlap_percent: float = setting(70., 'Minimum overlap (%)', minimum=1, maximum=100)
