"""Track the time axis of analyzed outputs through offline transforms."""
from dataclasses import dataclass, replace
from math import prod

import numpy as np

from backend.nodes.shared.array_ops import RANKINGS, REDUCTIONS, axis_index, plan_slice, plan_transpose, reduction_axes
from backend.transforms.chain import compile_step
from backend.transforms.offline.window import time_axis


@dataclass(frozen=True)
class TimeAxis:
    axis: int
    hop_ms: float
    origin_ms: float = 0

    def sliced(self, start, end):
        return replace(self, origin_ms=self.origin_ms + start * self.hop_ms)

    def sampled(self, stride):
        return replace(self, hop_ms=self.hop_ms * stride)

    def payload(self):
        return {'kind': 'uniform', 'hopMs': self.hop_ms, 'originMs': self.origin_ms}


@dataclass(frozen=True)
class IndexedTimeAxis:
    axis: int
    edges_ms: tuple[float, ...]

    def sliced(self, start, end):
        return replace(self, edges_ms=self.edges_ms[start:end + 1])

    def sampled(self, stride):
        return replace(self, edges_ms=(*self.edges_ms[:-1:stride], self.edges_ms[-1]))

    def payload(self):
        return {'kind': 'indexed', 'edgesMs': self.edges_ms}


def transform_timing(timing, shape, step, output):
    kind = step['kind']
    axis = timing.axis
    rank = len(shape)
    if kind == 'difference' and axis == rank - 1:
        return timing.sliced(1, shape[axis])
    if kind == 'window' and step.get('mode') is None:
        return replace(timing, axis=axis + 1)
    if kind == 'slice' and axis == axis_index(step['axis'], rank):
        selection, _ = plan_slice(shape, step['axis'], step.get('start'), step.get('end'))
        start, end, _ = selection[axis].indices(shape[axis])
        return timing.sliced(start, end)
    if kind == 'reverse' and axis == axis_index(step['axis'], rank):
        if isinstance(timing, IndexedTimeAxis):
            return None
        return replace(timing, hop_ms=-timing.hop_ms, origin_ms=timing.origin_ms + (shape[axis] - 1) * timing.hop_ms)
    if (kind == 'sort' or kind in RANKINGS) and axis == axis_index(step.get('axis', -1), rank):
        return None
    if kind == 'transpose':
        axes, _ = plan_transpose(shape, step.get('axes'))
        return replace(timing, axis=axes.index(axis))
    if kind == 'reshape':
        target = next((index for index, count in enumerate(output) if count == shape[axis]
                       and prod(output[:index]) == prod(shape[:axis])
                       and prod(output[index + 1:]) == prod(shape[axis + 1:])), None)
        return None if target is None else replace(timing, axis=target)
    if kind in REDUCTIONS or kind in {'select', 'interpolate_peak'}:
        removed = reduction_axes(step.get('axes'), rank) if kind in REDUCTIONS else (axis_index(step.get('axis', -1), rank),)
        if removed is None or axis in removed:
            return None
        return replace(timing, axis=axis - sum(index < axis for index in removed))
    return timing


class ViewTiming:
    def __init__(self, nodes, runtime, graph, duration_ms):
        self.uniform = {}
        self.indexed = {}
        self.relays = {}
        self.stacks = {}
        self.transforms = {output.output: (output.source, output.chain)
                           for node in nodes for output in node.output_transforms.values()}
        self.transforms.update({element: (output.source, output.chain[:index + 1])
                                for node in nodes for output in node.output_transforms.values()
                                for index, element in enumerate(output.step_outputs)})
        self.untimed = {transform.source if (transform := node.output_transforms.get(name)) is not None
                        else node.stream_element(name) for node in nodes
                        for name, metadata in node.pending_terminals.items() if metadata.get('untimed')}
        for node in nodes:
            for output, (hop, origin) in node.playback_grids.items():
                hop_ms = node.stream_element(hop).value.item()
                origin_ms = node.stream_element(origin).value.item() if origin else 0
                self.uniform[self._output(node, output)] = TimeAxis(0, hop_ms, origin_ms)
            for output, input_ in node.playback_sources.items():
                self.relays[self._output(node, output)] = node.stream_element(input_)
            if node.nodeName == 'Stack':
                self.stacks[self._output(node, 'data')] = node.group
        for spec in graph.nodes:
            node = runtime.nodes[spec.id]
            for port, binding in (spec.playbackTiming or {}).items():
                target = self._output(node, port)
                starts = self._endpoint(runtime, binding.starts)
                frame_ms = self._endpoint(runtime, binding.frameMs)
                if target is None or starts is None or frame_ms is None:
                    continue
                shape = np.shape(target.value)
                if not -len(shape) <= binding.axis < len(shape):
                    continue
                axis = binding.axis % len(shape)
                starts, frame_ms = np.asarray(starts.value), np.asarray(frame_ms.value)
                count = shape[axis]
                if (starts.ndim != 1 or starts.dtype.kind not in 'iuf' or count == 0 or count > len(starts)
                        or frame_ms.size != 1 or frame_ms.dtype.kind not in 'iuf'):
                    continue
                edges = np.r_[starts[:count + 1] * frame_ms.item(), duration_ms][:count + 1]
                if (frame_ms.item() > 0 and np.isfinite(edges).all() and edges[0] >= 0
                        and np.all(np.diff(edges) > 0)):
                    self.indexed[target] = IndexedTimeAxis(axis, tuple(edges))
        self.cache = {}

    @staticmethod
    def _output(node, port):
        transform = node.output_transforms.get(port)
        return transform.source if transform is not None and transform.source.name == port else node.stream_element(port)

    @staticmethod
    def _endpoint(runtime, endpoint):
        node = runtime.nodes.get(endpoint.nodeId)
        return node.stream_element(endpoint.element) if node is not None else None

    def _stack(self, group):
        grids = [self._stack(source) if source in group.groups else self.for_element(source)
                 for source in group.sources]
        if grids and grids[0] is not None and all(grid == grids[0] for grid in grids):
            grid = grids[0]
            return replace(grid, axis=grid.axis + (group.axis <= grid.axis))
        return None

    def for_element(self, element):
        if element is None:
            return None
        if element not in self.cache:
            self.cache[element] = self._find(element)
        return self.cache[element]

    def _find(self, element):
        if element in self.indexed:
            return self.indexed[element]
        if element in self.untimed:
            return None
        if (transform := self.transforms.get(element)) is not None:
            source, chain = transform
            timing = self.for_element(source)
            shape = np.shape(source.value)
            for step in chain:
                if timing is None:
                    break
                output, _ = compile_step(step, shape)
                timing = transform_timing(timing, shape, step, output)
                shape = output
            return timing
        if element._value_source is not None:
            return self.for_element(element._value_source)
        if element in self.relays:
            source = self.relays[element]
            grid = self.for_element(source)
            shape = np.shape(element.value)
            if grid is not None and grid.axis < len(shape) and shape[grid.axis] == np.shape(source.value)[grid.axis]:
                return grid
            return None
        if element in self.stacks:
            return self._stack(self.stacks[element])
        return self.uniform.get(element)


def window_output_axis(step, rank):
    if step and step['kind'] == 'window' and step.get('mode') is None:
        return 1 + time_axis(step, rank - 1)
