"""Assign a stable RGB color to each cluster within a track."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.nodes.offline.rgb_projection import principal_scores
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


class OfflineClusterProjection(CNode, AudioUpdatable):
    nodeName = 'OfflineClusterProjection'
    map_compatible = False
    ui = {
        'title': 'Cluster Projection',
        'description': 'Project feature rows into three dimensions and assign one RGB color per cluster.',
        'category': 'features',
        'fields': [{'name': name, 'control': 'port'} for name in ('profiles', 'labels')],
        'views': [{'kind': 'rgb-timeline', 'data': 'data', 'label': 'Cluster RGB', 'frameAxis': 0}],
    }

    def __init__(self, profiles=None, labels=None, alias=None):
        super().__init__(self.nodeName, {
            'profiles': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'labels': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'data': {'io': 'out', 'untimed': True},
        }, alias=alias)
        self.profiles = DataElement(self, 'profiles', np.zeros((1, 1)) if profiles is None else profiles)
        self.labels = DataElement(self, 'labels', np.ones(1) if labels is None else labels)
        self.data = DataElement(self, 'data', np.zeros((len(self.profiles.value), 3), dtype=np.uint8))

    def c_update(self):
        rows, labels = self.profiles.value, self.labels.value
        if (rows.ndim != 2 or not rows.shape[1] or labels.shape != (len(rows),)
                or not np.isfinite(rows).all() or not np.isfinite(labels).all()):
            raise ValueError('Connect finite feature rows and one cluster label per row')
        if not len(rows):
            self.data.value = np.empty((0, 3), dtype=np.uint8)
            return
        projected = principal_scores(rows)
        groups, order, counts = np.unique(labels, return_inverse=True, return_counts=True)
        centers = np.zeros((len(groups), 3))
        np.add.at(centers[:, :projected.shape[1]], order, projected)
        centers /= counts[:, None]
        relative = centers - centers.min(axis=0)
        spans = relative.max(axis=0)
        rgb = np.divide(relative, spans, out=np.full_like(relative, 0.5), where=spans > 1e-8)
        self.data.value = np.rint(40 + 190 * rgb[order]).astype(np.uint8)
