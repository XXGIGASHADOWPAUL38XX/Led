"""Pass a signal through the graph's standard output transform pipeline."""
import numpy as np

from backend.components.elements.parameters import DataElement
from backend.overrides.CNode import CNode


class TransformNode(CNode):
    nodeName = 'Transform'
    legacy_names = ('PeakFilter',)
    ui = {
        'title': 'Placeholder',
        'description': 'Pass data through unchanged. Inspect the output or add transforms.',
        'category': 'transforms',
        'fields': [{'name': 'input_value', 'control': 'port', 'label': 'Input'}],
        'views': [{'kind': 'bars', 'data': 'data', 'label': 'Data'}],
    }

    def __init__(self, input_value=None, alias=None):
        super().__init__(self.nodeName, {'input_value': {'io': 'in', 'adaptiveShape': True, 'acceptsEmpty': True},
                                        'data': {'io': 'out'}}, alias=alias)
        self.input_value = DataElement(self, 'input_value', np.zeros(1) if input_value is None else input_value)
        self.data = DataElement(self, 'data', self.input_value)

    @staticmethod
    def migrate_graph(node, graph):
        if node['type'] == 'PeakFilter':
            peaks = node.setdefault('parameters', {}).pop('peaks_to_keep', 20)
            node.setdefault('transforms', {}).setdefault('data', []).insert(0, {'kind': 'peak_filter', 'peaks': peaks})
