"""Resolve and execute saved offline template dependencies for one track."""
import logging

from backend.api.protocol import decode
from backend.api.schemas import NodeAsset
from backend.nodes.offline.boundaries import Result, ResultInput
from backend.nodes.offline.runtime import run


logger = logging.getLogger(__name__)


def read_asset(library, asset_id):
    return NodeAsset.model_validate(decode(library.read(asset_id))['payload'])


def result_names(graph, *, stream_only=False):
    return [node.parameters.get('result_name', 'result').strip() for node in graph.nodes
            if node.type == Result.nodeName and (not stream_only or node.parameters.get('stream_output', True))]


def result_inputs(graph):
    return [node for node in graph.nodes if node.type == ResultInput.nodeName]


class OfflinePipeline:
    def __init__(self, library, asset_ids=(), graph=None):
        self.graphs = {}
        self.assets = {}
        visiting = set()

        def add(asset_id, target=None):
            if asset_id in visiting:
                raise ValueError(f'Offline template dependency cycle at {asset_id!r}')
            if asset_id in self.graphs:
                return
            visiting.add(asset_id)
            if target is None:
                asset = read_asset(library, asset_id)
                self.assets[asset_id] = asset
                target = asset.graph
            for node in result_inputs(target):
                source = node.parameters.get('asset_id')
                name = node.parameters.get('result_name')
                if not source or not name:
                    raise ValueError(f'Choose a template and result for {node.id}')
                add(source)
                if name not in result_names(self.graphs[source]):
                    raise ValueError(f'Offline template {source!r} has no result {name!r}')
            self.graphs[asset_id] = target
            visiting.remove(asset_id)

        for id_ in asset_ids:
            add(id_)
        if graph is not None:
            add(None, graph)

    @classmethod
    def for_player(cls, library, stages):
        pipeline = cls(library)
        for stage in stages:
            asset = read_asset(library, stage.templateId)
            graph = asset.graph.model_copy(deep=True)
            inputs = result_inputs(graph)
            if stage.inputs.keys() != {node.id for node in inputs}:
                raise ValueError(f'Connect all inputs for {asset.metadata.name}')
            for node in inputs:
                binding = stage.inputs[node.id]
                source = pipeline.graphs.get(binding.stageId)
                if source is None or binding.resultName not in result_names(source):
                    raise ValueError(f'Choose an available output for {asset.metadata.name} · {node.id}')
                node.parameters.update(asset_id=binding.stageId, result_name=binding.resultName)
            pipeline.graphs[stage.id] = graph
            pipeline.assets[stage.id] = asset
        return pipeline

    def execute(self, audio=None, rate=None, *, genre='', track_id='', tolerate_failures=False, on_stage=None):
        completed = {}
        analysis = None
        failed = False
        for asset_id, graph in self.graphs.items():
            if on_stage is not None:
                on_stage(asset_id, None)
            try:
                if asset_id is None:
                    analysis = run(graph, audio, rate, genre=genre, track_id=track_id, inputs=completed, include_views=True)
                else:
                    completed[asset_id] = run(graph, audio, rate, genre=genre, track_id=track_id, inputs=completed)
            except Exception:
                if not tolerate_failures:
                    raise
                logger.exception('Could not compute offline template %s', asset_id)
                failed = True
            else:
                if on_stage is not None:
                    on_stage(asset_id, completed)
        return completed, analysis, failed
