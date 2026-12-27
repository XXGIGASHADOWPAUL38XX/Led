"""Cluster whole-track feature rows and find sustained label changes."""
from math import prod

import numpy as np
from scipy.spatial.distance import pdist

from backend.components.elements.parameters import DataElement, Parameter
from backend.nodes.shared.clustering import average_linkage_labels
from backend.overrides.CNode import CNode
from backend.updatable.updatable import AudioUpdatable


def sustained_changes(labels, minimum_rows):
    changes = np.zeros(len(labels), dtype=np.int8)
    if labels.size:
        starts = np.r_[0, np.flatnonzero(labels[1:] != labels[:-1]) + 1]
        sustained = starts[np.diff(starts, append=len(labels)) >= minimum_rows]
        groups = labels[sustained]
        changes[sustained[1:][groups[1:] != groups[:-1]]] = 1
    return changes


class OfflineClustering(CNode, AudioUpdatable):
    nodeName = 'OfflineClustering'
    map_compatible = False
    ui = {
        'title': 'Clustering',
        'description': 'Group similar rows across the track, comparing every position in each row.',
        'category': 'features',
        'fields': [{'name': 'profiles', 'control': 'port', 'label': 'Rows × Features…'},
                   {'name': 'similarity_cutoff', 'control': 'slider', 'label': 'Similarity cutoff'},
                   {'name': 'minimum_rows', 'control': 'slider', 'label': 'Rows to confirm', 'step': 1}],
        'views': [{'kind': 'history', 'data': 'data', 'label': 'Cluster labels', 'open': True},
                  {'kind': 'history', 'data': 'changes', 'label': 'Sustained changes'}],
    }

    def __init__(self, profiles=None, similarity_cutoff=0.6, minimum_rows=4, alias=None):
        super().__init__(self.nodeName, {
            'profiles': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
            'data': {'io': 'out', 'untimed': True},
            'changes': {'io': 'out', 'untimed': True},
        }, alias=alias)
        self.profiles = DataElement(self, 'profiles', np.zeros((1, 1)) if profiles is None else profiles)
        self.similarity_cutoff = Parameter(self, 'similarity_cutoff', similarity_cutoff, minimum=0, maximum=1)
        self.minimum_rows = Parameter(self, 'minimum_rows', minimum_rows, minimum=1, maximum=128, integer=True)
        self.data = DataElement(self, 'data', np.ones(len(self.profiles.value), dtype=np.intp))
        self.changes = DataElement(self, 'changes', np.zeros(len(self.profiles.value), dtype=np.int8))

    def c_update(self):
        rows = np.asarray(self.profiles.value)
        width = prod(rows.shape[1:])
        if rows.ndim < 2 or not width or rows.dtype.kind not in 'biuf' or not np.isfinite(rows).all() or np.any(rows < 0):
            raise ValueError('Clustering requires rows of finite nonnegative features')
        rows = rows.reshape(len(rows), width)
        # Convert Bray–Curtis to the weighted Jaccard distance used by Similarity.
        distances = pdist(rows, metric='braycurtis')
        np.nan_to_num(distances, copy=False, nan=0.0)
        distances = 2 * distances / (1 + distances)
        labels = average_linkage_labels(distances, len(rows), self.similarity_cutoff.value)
        self.data.value = labels
        self.changes.value = sustained_changes(labels, int(self.minimum_rows.value))
