from dataclasses import dataclass
import json
from typing import TYPE_CHECKING

import numpy as np

from backend.api.protocol import DTYPES, from_json
from backend.api.schemas import SubgraphDefinition
from backend.components.elements import AnalysableElement
from backend.components.elements.element import Element
from backend.components.elements.parameters import DataElement, validate_shape
from backend.overrides.array_input_node import ArrayInputNode
from backend.updatable.updatable import AudioUpdatable

if TYPE_CHECKING:
    from backend.api.runtime import Runtime


@dataclass
class SubgraphSlice:
    runtime: 'Runtime'
    source: DataElement
    output: Element | None


class MapSubgraphNode(ArrayInputNode, AudioUpdatable):
    """Run an isolated processing subgraph per row of an array."""

    nodeName = 'MapSubgraph'
    map_compatible = False
    max_slices = 64

    @classmethod
    def can_lookahead(cls):
        return True
    ui = {
        'title': 'Map Subgraph',
        'description': 'Run a processing graph independently for each row and stack its outputs.',
        'category': 'transforms',
        'fields': [
            {'name': 'input_data', 'control': 'port'},
            {'name': 'shape', 'control': 'shape', 'label': 'Input shape', 'rebuild': True},
        ],
        'views': [],
    }

    def __init__(self, input_data=None, shape=None, alias=None):
        super().__init__(self.nodeName, {'input_data': {'io': 'in'}, 'data': {'io': 'out'}}, alias=alias)
        self.init_array_input('input_data', input_data, shape, (1, 20))
        self.data = AnalysableElement(self, 'data', np.zeros((self.shape.value[0], 1)))
        self._slices = []
        self._staging = None

    def validate_parameters(self, changes):
        if 'shape' in changes:
            raise ValueError('Configure Map Subgraph to edit its input shape')
        super().validate_parameters(changes)
        shape = self.shape.value
        if len(shape) < 2 or not 1 <= shape[0] <= self.max_slices:
            raise ValueError(f'Map Subgraph requires a batch axis with 1–{self.max_slices} slices and an array per slice')

    @staticmethod
    def migrate_graph(node, graph):
        legacy = node.get('parameters', {}).pop('subgraph', '')
        if legacy.strip():
            node['subgraph'] = SubgraphDefinition.model_validate_json(legacy).model_dump()

    def prepare_graph(self, subgraph):
        if subgraph is None:
            return
        definition = SubgraphDefinition.model_validate(subgraph)
        graph = from_json(definition.graph.model_dump())
        catalog = self.parent.catalog
        for spec in graph['nodes']:
            kind = catalog.aliases.get(spec['type'], spec['type'])
            cls = catalog.classes.get(kind)
            if cls is None:
                raise ValueError(f'Unknown subgraph node type: {kind}')
            if not cls.can_map():
                raise ValueError(f'{kind} cannot run inside Map Subgraph')

        upstream = self.input_data.value
        in_key = (definition.input.nodeId, definition.input.element) if definition.input else None
        out_key = (definition.output.nodeId, definition.output.element) if definition.output else None
        first_slice = self._build_slice(catalog, graph, in_key, out_key, upstream)
        if in_key is None or first_slice.output is None:
            return
        output = np.asarray(first_slice.output.value)
        shape = validate_shape((len(upstream), *output.shape))
        if output.dtype.newbyteorder('<').str not in DTYPES:
            raise ValueError('Map Subgraph requires a numeric output with a supported dtype')
        self._staging = np.zeros(shape, dtype=output.dtype)
        self.data.value = np.zeros_like(self._staging)
        for _ in range(1, len(upstream)):
            self._build_slice(catalog, graph, in_key, out_key, upstream)

    def _build_slice(self, catalog, graph, in_key, out_key, upstream):
        source = DataElement(self, 'slice', np.zeros(upstream.shape[1:], dtype=upstream.dtype), register_in_node=False)
        runtime = type(self.parent)(catalog, preview=self.parent.preview, replay=self.parent.replay,
                                    inputs={in_key: source} if in_key else None)
        try:
            runtime.load(graph)
            output = runtime.element(*out_key) if out_key else None
            if out_key and runtime.nodes[out_key[0]].pending_terminals.get(out_key[1], {}).get('io') != 'out':
                raise ValueError('Map Subgraph output must reference an output terminal')
            lane = SubgraphSlice(runtime, source, output)
        except Exception:
            runtime.close()
            raise
        self._slices.append(lane)
        return lane

    def c_update(self):
        if self._staging is None:
            return
        upstream = self.input_data.value
        if upstream.shape != self.shape.value or upstream.dtype != self._slices[0].source.value.dtype:
            raise ValueError('Map Subgraph input shape or dtype changed; reconfigure the mapper')
        for index, (row, lane) in enumerate(zip(upstream, self._slices), start=1):
            lane.source.value[...] = row
            errors = lane.runtime.tick()
            if errors:
                error = errors[0]
                raise ValueError(f"Slice {index}, {error['nodeId']}: {error['message']}")
            output = np.asarray(lane.output.value)
            if output.shape != self._staging.shape[1:] or output.dtype != self._staging.dtype:
                raise ValueError(f'Slice {index} changed its output shape or dtype')
            self._staging[index - 1] = output
        self.data.value[...] = self._staging

    def child_descriptors(self):
        if not self._slices:
            return {'children': []}
        runtime = self._slices[0].runtime
        return {'children': [runtime.describe(node) for node in runtime.nodes.values()]}

    def editing_runtime(self):
        if not self._slices:
            raise ValueError('Add a processing node first')
        return self._slices[0].runtime

    def analysis_slices(self):
        return (lane.runtime for lane in self._slices)

    def stream_element(self, name):
        if not name.startswith('@map/'):
            return super().stream_element(name)
        try:
            index, child, terminal = json.loads(name[5:])
            if type(index) is int and 0 <= index < len(self._slices):
                node = self._slices[index].runtime.nodes.get(child)
                return node.stream_element(terminal) if node is not None else None
        except (TypeError, ValueError):
            return None

    def _close_slices(self):
        for lane in reversed(self._slices):
            lane.runtime.close()
        self._slices.clear()

    def close(self):
        self._close_slices()
        super().close()
