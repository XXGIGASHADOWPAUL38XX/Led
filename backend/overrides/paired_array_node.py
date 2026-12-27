"""Adaptive ports for two numeric arrays with a shared shape rule."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode


class PairedArrayNode(CNode):
    def init_pair(self, left, right, default_shape):
        a = DataElement(self, *left)
        b = DataElement(self, *right)
        for port, partner in ((a, b), (b, a)):
            self.pending_terminals[port.name]['adaptiveShape'] = True
            if port.value is None:
                port.value = np.zeros(default_shape if partner.value is None else np.shape(partner.value))
            if np.asarray(port.value).dtype.kind not in 'biuf':
                raise ValueError(f'{port.name} must be a numeric array')
        self.pair_shape(a, b)
        return a, b

    def pair_shape(self, left, right):
        return self.resolve_pair_shape(np.shape(left.value), np.shape(right.value))

    @staticmethod
    def resolve_pair_shape(left, right):
        return np.broadcast_shapes(left, right)
