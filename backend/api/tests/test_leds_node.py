from copy import deepcopy
from pathlib import Path
import unittest

import numpy as np

from backend.api.protocol import decode, encode
from backend.api.runtime import Runtime


class LedsNodeTests(unittest.TestCase):
    def setUp(self):
        self.runtime = Runtime(preview=True)

    def tearDown(self):
        self.runtime.close()

    def test_catalog_exposes_only_the_renamed_node(self):
        self.assertIn('LedsNode', self.runtime.catalog.classes)
        self.assertNotIn('BarGraphChart', self.runtime.catalog.classes)
        self.assertEqual(self.runtime.catalog.classes['LedsNode'].ui['title'], 'LEDs')

    def test_large_neons_exposes_its_rgba_output_as_a_live_room_band(self):
        template = Path(__file__).resolve().parents[2] / 'templates' / 'node_templates' / 'large_neons.led'
        self.runtime.load(decode(template.read_bytes())['payload']['graph'])
        lights, = [node for node in self.runtime.nodes.values() if node.nodeName == 'LedsNode']
        source = self.runtime.nodes['XYZ RGBA'].rgba
        self.assertEqual(lights.number_points.value, 180)
        np.testing.assert_array_equal(lights.data.value, np.ones(180))
        for rgba in ([255, 0, 0, 255], [0, 255, 0, 128], [0, 0, 255, 0]):
            source.value = np.tile(rgba, (180, 1))
            frame = self.runtime.frame({(lights.name(), 'brushes')})
            np.testing.assert_array_equal(frame[0]['value'], source.value)

    def test_legacy_graphs_keep_ids_values_and_connections_and_save_the_canonical_type(self):
        graph = {'nodes': [
            {'id': 'brightness', 'type': 'ConstantArray', 'parameters': {'length': 3, 'input_value': .5}},
            {'id': 'old_lights', 'type': 'BarGraphChart', 'parameters': {'number_points': 3, 'brushes': [[255, 0, 0, 255]] * 3}},
        ], 'connections': [{'id': 'wire', 'source': {'nodeId': 'brightness', 'element': 'data'},
                            'target': {'nodeId': 'old_lights', 'element': 'data'}}]}
        original = deepcopy(graph)
        self.runtime.load(graph)
        self.assertEqual(graph, original)
        self.assertEqual(self.runtime.nodes['old_lights'].nodeName, 'LedsNode')
        self.assertEqual(self.runtime.graph['connections'], graph['connections'])
        self.runtime.tick()
        np.testing.assert_array_equal(self.runtime.nodes['old_lights'].data.value, [.5] * 3)
        saved = decode(encode({'type': 'template', 'payload': {'graph': self.runtime.graph}}))['payload']['graph']
        self.assertEqual(saved['nodes'][1]['type'], 'LedsNode')
        self.runtime.load(saved, replace=True)
        self.assertEqual(self.runtime.nodes['old_lights'].number_points.value, 3)
