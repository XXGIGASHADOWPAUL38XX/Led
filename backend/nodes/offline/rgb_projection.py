"""Fit three principal components to whole-track feature rows."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def principal_scores(rows):
    centered = rows - rows.mean(axis=0)
    _, _, basis = np.linalg.svd(centered, full_matrices=False)
    basis = basis[:3]
    anchors = basis[np.arange(len(basis)), np.abs(basis).argmax(axis=1)]
    return centered @ (basis * np.sign(anchors[:, None])).T


def normalize_channels(scores):
    low = scores.min(axis=0)
    spans = scores.max(axis=0) - low
    # Leave constant channels neutral, including numerical noise in rank-deficient fits.
    threshold = np.finfo(scores.dtype).eps * max(scores.shape) * spans.max()
    return np.divide(scores - low, spans, out=np.full_like(scores, 0.5), where=spans > threshold)


class OfflinePCA(CNode, AudioUpdatable):
    # Keep the saved node type and RGB port stable for existing graphs.
    nodeName = 'OfflineRgbProjection'
    map_compatible = False
    playback_sources = dict.fromkeys(('data', 'scores'), 'profiles')
    ui = {
        'title': 'PCA',
        'description': 'Project feature rows onto the three directions with the most variance.',
        'category': 'features',
        'fields': [{'name': 'profiles', 'control': 'port', 'label': 'Rows × Features'}],
        'views': [
            {'kind': 'bars', 'data': 'scores', 'label': 'Component scores', 'frameAxis': 0},
            {'kind': 'rgb-timeline', 'data': 'data', 'label': 'Frame RGB', 'frameAxis': 0},
        ],
    }

    def __init__(self, profiles=None, alias=None):
        super().__init__(self.nodeName, {
            'profiles': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'scores': {'io': 'out'},
            'data': {'io': 'out'},
        }, alias=alias)
        self.profiles = DataElement(self, 'profiles', np.zeros((1, 1)) if profiles is None else profiles)
        self.scores = DataElement(self, 'scores', np.zeros((len(self.profiles.value), 3)))
        self.data = DataElement(self, 'data', np.zeros((len(self.profiles.value), 3), dtype=np.uint8))

    def c_update(self):
        rows = np.asarray(self.profiles.value, dtype=np.float64)
        if rows.ndim != 2 or not rows.shape[1] or not np.isfinite(rows).all():
            raise ValueError('Connect a rows × features matrix of finite values')
        colors = np.full((len(rows), 3), 128, dtype=np.uint8)
        components = np.zeros(colors.shape)
        if len(rows):
            scores = principal_scores(rows)
            components[:, :scores.shape[1]] = scores
            colors[:, :scores.shape[1]] = np.rint(255 * normalize_channels(scores)).astype(np.uint8)
        self.scores.value = components
        self.data.value = colors
