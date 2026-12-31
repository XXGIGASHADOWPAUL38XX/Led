"""Evaluate saved offline graphs on bounded background workers."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass
from functools import cache
import json
from math import ceil, prod

import numpy as np

from backend.components.elements.signal import isolated_signals
from backend.nodes.offline.boundaries import Result, ResultInput, TrackInput, prior_results, track
from backend.nodes.offline.frame_features import OfflineBuffer
from backend.nodes.offline.segment_array import SegmentArray
from backend.nodes.offline.view_timing import IndexedTimeAxis, ViewTiming, window_output_axis
from backend.nodes.shared.array_ops import RANKINGS, rank_preview
from backend.nodes.shared.correlate_node import CorrelateNode
from backend.nodes.shared.similarity_node import SimilarityNode
from backend.nodes.shared.map_value_node import MapValueNode
from backend.nodes.shared.transform_node import TransformNode
from backend.registry.catalog import NodeCatalog


workers = ThreadPoolExecutor(max_workers=1, thread_name_prefix='offline-analysis')
VIEW_FRAME_VALUES = 262144
STEP_PREVIEW_VALUES = 1048576


@dataclass(frozen=True)
class ViewFrames:
    data: np.ndarray
    count: int
    stride: int


@dataclass(frozen=True)
class SegmentPreview:
    data: np.ndarray
    boundaries: np.ndarray
    count: int
    stride: int


@dataclass(frozen=True)
class Analysis:
    results: dict[str, 'Output']
    views: dict[str, dict[str, np.ndarray | str]]
    frames: dict[str, dict[str, ViewFrames]]
    stems: dict[str, dict[str, np.ndarray]]
    frame_hops: dict[int, float]
    timing: dict[str, dict[str, TimeAxis | IndexedTimeAxis]]
    segments: dict[str, SegmentPreview]


@dataclass(frozen=True)
class Output:
    data: np.ndarray
    hop_ms: float
    stream: bool = True

    def frame(self, elapsed_ms):
        if not self.hop_ms:
            return self.data
        index = min(max(0, int(elapsed_ms / self.hop_ms + 1e-9)), len(self.data) - 1)
        return self.data[index:index + 1] if self.data.ndim == 1 else self.data[index]


@cache
def catalog():
    from backend.nodes.offline.beat_frame_average import BeatFrameAverage
    from backend.nodes.offline.beat_grid import BeatGrid
    from backend.nodes.offline.cluster_projection import OfflineClusterProjection
    from backend.nodes.offline.clustering import OfflineClustering
    from backend.nodes.offline.feature_sequencer_recognition import FeatureSequencerRecognition
    from backend.nodes.offline.frame_difference import OfflineFrameDifference
    from backend.nodes.offline.frame_features import FEATURE_NODES
    from backend.nodes.offline.frequency_bands import OfflineFrequencyBands
    from backend.nodes.offline.lowpass import OfflineLowpass
    from backend.nodes.offline.music_stems import OfflineMusicStems
    from backend.nodes.offline.nonzero_distances import OfflineNonzeroDistances
    from backend.nodes.offline.recurrence import OfflineRecurrence
    from backend.nodes.offline.rgb_projection import OfflinePCA
    from backend.nodes.offline.section_spectral_contrast import SectionSpectralContrast
    from backend.nodes.offline.sequencer_recognition import SequencerRecognition
    from backend.nodes.offline.stack import OfflineStackNode
    from backend.nodes.offline.tempo_window import TempoWindow
    from backend.nodes.online.pipelines.transforms.map_subgraph_node import MapSubgraphNode
    from backend.nodes.online.pipelines.transforms.operator_node import OperatorPipelineNode
    from backend.nodes.online.pipelines.transforms.value_transformer import ValueTransformerPipelineNode
    from backend.nodes.online.simple.constant_array import ConstantArrayNode

    return NodeCatalog((TrackInput, ResultInput, Result, ConstantArrayNode, OperatorPipelineNode, ValueTransformerPipelineNode,
                        OfflineStackNode, TransformNode, MapSubgraphNode, CorrelateNode, SimilarityNode, MapValueNode,
                        TempoWindow, OfflineFrameDifference, BeatGrid, BeatFrameAverage, SegmentArray, SectionSpectralContrast, OfflineClustering,
                        OfflineClusterProjection, OfflinePCA, OfflineFrequencyBands, SequencerRecognition, FeatureSequencerRecognition,
                        OfflineLowpass, OfflineMusicStems, OfflineNonzeroDistances, OfflineRecurrence, *FEATURE_NODES))


def initial_graph():
    return {'nodes': [
        {'id': 'track', 'type': TrackInput.nodeName, 'position': [0, 0], 'parameters': {}},
        {'id': 'result', 'type': Result.nodeName, 'position': [380, 0], 'parameters': {}},
    ], 'connections': []}


@contextmanager
def graph_runtime(graph, audio, rate, genre='', inputs=None, *, track_id=''):
    from backend.nodes.offline.graph_runtime import OfflineRuntime

    with isolated_signals():
        runtime = OfflineRuntime(catalog(), preview=True, replay=True)
        token = track.set((audio, rate, genre, track_id) if audio is not None else None)
        result_token = prior_results.set(inputs)
        try:
            runtime.load(graph.model_dump())
            yield runtime
        finally:
            prior_results.reset(result_token)
            track.reset(token)
            runtime.close()


def results(runtime, *, required):
    found = {}
    for node in runtime.nodes.values():
        if node.nodeName != Result.nodeName:
            continue
        value = node.value.value
        if value is None:
            if required:
                raise ValueError(f'Connect the input of result {node.result_name.value.strip()}')
            continue
        name = node.result_name.value.strip()
        if not name or name in found:
            raise ValueError('Result names must be nonempty and unique')
        value = np.atleast_1d(value)
        if value.dtype.kind not in 'biuf' or not np.isfinite(value).all():
            raise ValueError(f'Result {name} must contain finite numeric values')
        hop_ms = node.series_hop()
        if hop_ms and not value.size:
            raise ValueError(f'Timed result {name} needs at least one frame')
        found[name] = Output(value.copy(), hop_ms, node.stream_output.value)
    if required and not found:
        raise ValueError('Add and connect a Result node')
    return found


def frame_preview(value, budget=VIEW_FRAME_VALUES):
    count = value.shape[0]
    size = prod(value.shape[1:])
    stride = max(1, ceil(count / max(1, budget // size)))
    sampled = value[::stride]
    if size > budget:
        sampled = sampled.reshape(len(sampled), size)[:, ::ceil(size / budget)]
    return ViewFrames(sampled.copy(), count, stride)


def segment_preview(signal, boundaries):
    count = len(signal)
    if not signal.size:
        return SegmentPreview(np.empty(0), boundaries, count, 1)
    stride = max(1, ceil(count / 4096))
    if stride == 1 and signal.ndim == 1:
        return SegmentPreview(signal.copy(), boundaries, count, stride)
    starts = np.arange(0, count, stride)
    low = np.minimum.reduceat(signal, starts, axis=0).reshape(len(starts), -1).min(axis=1)
    high = np.maximum.reduceat(signal, starts, axis=0).reshape(len(starts), -1).max(axis=1)
    return SegmentPreview(np.stack((low, high)), boundaries, count, stride)


def run(graph, audio=None, rate=None, *, genre='', track_id='', include_views=False, inputs=None):
    from backend.nodes.offline.music_stems import OfflineMusicStems

    with graph_runtime(graph, audio, rate, genre, inputs, track_id=track_id) as runtime:
        tracks = [node for node in runtime.nodes.values() if node.nodeName == TrackInput.nodeName]
        if len(tracks) != 1:
            raise ValueError('Use one Track Input node')
        errors = runtime.tick()
        if errors:
            raise ValueError(errors[0]['message'])
        outputs = results(runtime, required=not include_views)
        if not include_views:
            return outputs
        views = {}
        frames = {}
        stems = {}
        timing = {}
        segments = {}
        hops = {}
        for node in runtime.nodes.values():
            if node.nodeName == OfflineBuffer.nodeName:
                hops.setdefault(len(node.data.value), set()).add(1000 * node.stride / node.rate)
        frame_counts = set(hops)
        for value in outputs.values():
            if value.hop_ms and value.data.ndim == 1 and len(value.data) not in frame_counts:
                hops.setdefault(len(value.data), set()).add(value.hop_ms)
        frame_hops = {count: next(iter(scales)) for count, scales in hops.items() if len(scales) == 1}
        preview_nodes = [(node, node.name(), None) for node in runtime.nodes.values()]
        for node in runtime.nodes.values():
            if node.nodeName == 'MapSubgraph':
                preview_nodes.extend((child, node.name(), index)
                                     for index, lane in enumerate(node.analysis_slices())
                                     for child in lane.nodes.values())
        source = tracks[0]
        duration_ms = len(source.audio.value) * 1000 / source.sample_rate.value.item()
        clocks = ViewTiming([node for node, _, _ in preview_nodes], runtime, graph, duration_ms)
        sampled_ports = sum(sum(len(output.step_outputs) for output in node.output_transforms.values())
                            + (len(node.pending_terminals) if lane is not None else 0)
                            for node, _, lane in preview_nodes)
        step_budget = max(1, min(VIEW_FRAME_VALUES, STEP_PREVIEW_VALUES // max(1, sampled_ports)))
        for node, owner, lane in preview_nodes:
            if node.nodeName == SegmentArray.nodeName:
                signal, axis = node.signal()
                preview = segment_preview(signal, node.boundaries)
                segments[owner] = preview
                grid = clocks.for_element(node.input_data)
                if grid is not None and grid.axis == axis:
                    timing.setdefault(owner, {})['input_data'] = grid.sampled(preview.stride)
            if node.nodeName == OfflineMusicStems.nodeName:
                if node.source is None or not node.samples:
                    continue
                if lane is None:
                    stems[owner] = dict(zip(node.names, node.stem_pcm()))
            ports = {}
            framed_ports = {view['data'] for view in node.ui['views'] if view.get('frameAxis') == 0}
            line_ports = {view['data'] for view in node.ui['views']
                          if view['kind'] in {'history', 'waveform', 'count-bars', 'sequence-grid'} and 'data' in view}
            view_status = {view['status'] for view in node.ui['views'] if view.get('status')}
            names = [name for name, options in node.pending_terminals.items()
                     if options['io'] == 'out' and (not options.get('internal') or name in view_status)]
            names.extend(f'@step/{index}/{port}' for port, output in node.output_transforms.items()
                         for index in range(len(output.step_outputs)))
            for name in names:
                scoped = lane is not None
                key = f'@map/{json.dumps([lane, node.name(), name], ensure_ascii=False, separators=(",", ":"))}' if scoped else name
                element = node.stream_element(name)
                if element is None:
                    continue
                if type(element.value) is str:
                    ports[key] = element.value
                    continue
                value = np.asarray(element.value)
                if value.dtype.kind not in 'biuf':
                    continue
                if not value.size:
                    ports[key] = value.copy()
                    continue
                value = np.atleast_1d(value)
                _, chain = clocks.transforms.get(element, (None, ()))
                step = chain[-1] if chain else None
                if step and step['kind'] in RANKINGS:
                    ports[key] = rank_preview(value, step.get('axis', -1))
                    continue
                grid = clocks.for_element(element)
                sampled = scoped or name.startswith('@step/')
                budget = step_budget if sampled else VIEW_FRAME_VALUES
                window_axis = window_output_axis(step, value.ndim)
                frame_axis = 0 if name in framed_ports and not chain else window_axis
                if frame_axis is None and grid is not None and value.ndim > 1:
                    rows = value.size // value.shape[grid.axis]
                    if value.ndim > 2 or (rows > 8 and name not in line_ports):
                        frame_axis = grid.axis
                if frame_axis is not None and value.ndim > 1:
                    preview = frame_preview(np.moveaxis(value, frame_axis, 0), budget)
                    frames.setdefault(owner, {})[key] = preview
                    if grid is not None and grid.axis != frame_axis:
                        grid = None
                    if grid is not None:
                        grid = grid.sampled(preview.stride)
                else:
                    lines = np.moveaxis(value, grid.axis, -1) if grid is not None else value
                    if lines.ndim == 1 or (lines.ndim == 2 and (name in line_ports or lines.shape[0] <= 8)):
                        stride = max(1, ceil(lines.size / budget)) if sampled else 1
                        ports[key] = lines[..., ::stride].copy()
                        if grid is not None and stride > 1:
                            grid = grid.sampled(stride)
                    elif chain:
                        frames.setdefault(owner, {})[key] = frame_preview(value[None, ...], budget)
                        grid = None
                    else:
                        continue
                if grid is not None:
                    timing.setdefault(owner, {})[key] = grid
            if ports:
                views.setdefault(owner, {}).update(ports)
        return Analysis(outputs, views, frames, stems, frame_hops, timing, segments)
