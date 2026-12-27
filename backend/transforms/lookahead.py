"""Evaluate the upstream graph of a signed Window on the Stream Player's frame clock."""
from copy import deepcopy
from dataclasses import dataclass

import networkx as nx
import numpy as np

from backend.api.protocol import encode
from .remap import PREFIX as REMAP_PREFIX, controls as remap_controls


def chains(spec):
    for port, steps in spec.get('transforms', {}).items():
        yield port, port, steps
    for group in spec.get('transformGroups', ()):
        yield group['id'], group['source'], group['steps']


@dataclass(frozen=True)
class Request:
    player: str
    ancestors: frozenset
    port: str
    prefix: list
    end: int


class Lookahead:
    def __init__(self, runtime):
        self.runtime = runtime
        self.requests = {}
        self.clocks = {}
        self.upstream = {}
        self.microphone_inputs = set()
        self.branches = {}
        self.spans = {}

    def plan(self, specs, dependencies):
        requests, clocks, local = {}, {}, {}
        window_chains = {owner: list(chains(spec)) for owner, spec in specs.items()}
        window_chains = {owner: owner_chains for owner, owner_chains in window_chains.items()
                         if any(step['kind'] == 'window' for _, _, steps in owner_chains for step in steps)}
        microphones = set()
        for name in nx.topological_sort(dependencies):
            if specs[name]['type'] == 'StreamMic' or any(source in microphones for source in dependencies.predecessors(name)):
                microphones.add(name)
        if not window_chains:
            return requests, clocks, {}, microphones
        # The player publishes PCM independently of its constructor inputs.
        graph = dependencies.copy()
        players = {name for name, spec in specs.items() if spec['type'] == 'StreamPlayer'}
        for player in players:
            graph.remove_edges_from(list(graph.in_edges(player)))
        for owner, owner_chains in window_chains.items():
            ancestors = frozenset(nx.ancestors(graph, owner) | {owner})
            sources = players & ancestors
            if len(sources) == 1:
                clocks[owner] = next(iter(sources))
            horizons = {}
            for port, source, steps in owner_chains:
                horizon = horizons.get(source, 0)
                for index, step in enumerate(steps):
                    if step['kind'] != 'window':
                        continue
                    if step.get('mode') == 'difference':
                        raise ValueError(f'{owner}.{port} can only use Window difference offline')
                    if step['end'] <= 0:
                        continue
                    if owner in microphones:
                        raise ValueError(f'{owner}.{port} cannot use positive Window offsets with live microphone input')
                    if len(sources) != 1:
                        raise ValueError(f'{owner}.{port} needs one Stream Player source for positive Window offsets')
                    player = clocks[owner]
                    clock_ref = step.get('frameSource')
                    if clock_ref and clock_ref != {'nodeId': player, 'element': 'chunk_id'}:
                        raise ValueError(f'{owner}.{port} needs the Stream Player frame clock for lookahead')
                    for name in sorted(ancestors - {player}):
                        node_type = specs[name]['type']
                        if not self.runtime.catalog.classes[node_type].can_lookahead():
                            raise ValueError(f'{owner}.{port} cannot look ahead through {name} ({node_type})')
                    requests[owner, port, index] = Request(player, ancestors, port, steps[:index], step['end'])
                    horizon += step['end']
                horizons[port] = horizon
            local[owner] = max(horizons.values())

        upstream = {}
        for name in reversed(list(nx.topological_sort(graph))):
            demand = upstream.get(name, 0) + local.get(name, 0)
            if demand:
                for source in graph.predecessors(name):
                    upstream[source] = max(upstream.get(source, 0), demand)
        return requests, clocks, upstream, microphones

    def configure(self, configuration):
        requests, self.clocks, self.upstream, self.microphone_inputs = configuration
        for key in list(self.branches):
            branch = self.branches[key]
            if requests.get(key) != self.requests.get(key) or encode(branch.graph) != encode(self._graph(key, requests[key])):
                self.branches.pop(key).close()
        self.requests = requests

    def begin_frame(self):
        self.spans = {player: self.runtime.nodes[player].pcm_span() for player in set(self.clocks.values())}

    def clock(self, owner):
        player = self.clocks.get(owner)
        if player is None:
            return None
        span = self.spans.get(player)
        return (span.epoch, span.frame) if span is not None else (None, None)

    def invalidate(self, node_id):
        for key in list(self.branches):
            if node_id in self.requests[key].ancestors:
                self.branches.pop(key).close()

    def frames(self, key, start, end, shape, initial):
        request = self.requests[key]
        span = self.spans.get(request.player)
        if span is None:
            return np.full((end - start + 1, *shape), initial)
        branch = self.branches.get(key)
        if branch is None:
            graph = self._graph(key, request)
            branch = Branch(self.runtime, request, key[0], graph)
            self.branches[key] = branch
        return branch.frames(span, start, end, shape, initial)

    def _graph(self, key, request):
        owner = key[0]
        specs = []
        for source in self.runtime.graph['nodes']:
            name = source['id']
            if name not in request.ancestors:
                continue
            spec = deepcopy(source)
            spec.pop('position', None)
            if name == request.player:
                for name in ('audio_in', 'sample_rate_in', 'enqueue_token', 'user_callback'):
                    spec['parameters'].pop(name, None)
            if spec['id'] == owner:
                groups = spec.get('transformGroups', [])
                required = {request.port}
                for group in reversed(groups):
                    if group['id'] in required:
                        required.add(group['source'])
                spec['transforms'] = {
                    port: request.prefix if port == request.port else steps
                    for port, steps in spec.get('transforms', {}).items() if port in required
                }
                spec['transformGroups'] = [
                    {**group, 'steps': request.prefix} if group['id'] == request.port else group
                    for group in groups if group['id'] in required
                ]
            specs.append(spec)
        owner_spec = next(spec for spec in specs if spec['id'] == owner)
        controls = {name for _, _, steps in chains(owner_spec) for step in steps for name, _, _ in remap_controls(step)}
        connections = [edge for edge in self.runtime._connections
                       if edge['source']['nodeId'] in request.ancestors
                       and edge['target']['nodeId'] in request.ancestors
                       and edge['target']['nodeId'] != request.player
                       and (edge['target']['nodeId'] != owner or not edge['target']['element'].startswith(REMAP_PREFIX)
                            or edge['target']['element'] in controls)]
        return {'nodes': specs, 'connections': connections}

    def close(self):
        for branch in self.branches.values():
            branch.close()
        self.branches.clear()
        self.requests.clear()
        self.clocks.clear()
        self.upstream.clear()
        self.microphone_inputs.clear()
        self.spans.clear()


class Branch:
    def __init__(self, runtime, request, owner, graph):
        self.parent = runtime
        self.request = request
        self.owner = owner
        self.graph = graph
        self.runtime = None
        self.epoch = None
        self.cursor = None
        self.values = {}

    def _reset(self, span):
        self.close()
        self.runtime = type(self.parent)(self.parent.catalog, preview=True, replay=True)
        try:
            self.runtime.load(self.graph, offline_outputs=self.parent.offline_outputs)
        except Exception:
            self.close()
            raise
        self.epoch = span.epoch
        self.cursor = span.frame - 1
        self.values.clear()

    def frames(self, span, start, end, shape, initial):
        if self.epoch != span.epoch or self.cursor is None or span.frame + end < self.cursor:
            self._reset(span)
        first = span.frame + start
        last = min(span.frame + end, span.last_frame)
        self.values = {frame: value for frame, value in self.values.items() if frame >= first}
        player = self.runtime.nodes[self.request.player]
        parent_player = self.parent.nodes[self.request.player]
        player.replay_source = parent_player.replay_source or parent_player
        for frame in range(self.cursor + 1, last + 1):
            player.publish_frame(span.at_frame(frame))
            errors = self.runtime.tick()
            if errors:
                raise ValueError(f"Lookahead {errors[0]['nodeId']}: {errors[0]['message']}")
            if frame >= first:
                value = self.runtime.element(self.owner, self.request.port).value
                if np.shape(value) != shape:
                    raise ValueError('Lookahead changed the Window input shape')
                self.values[frame] = np.array(value, copy=True)
            self.cursor = frame
        result = np.full((end - start + 1, *shape), initial, dtype=float)
        for frame, value in self.values.items():
            if first <= frame <= last:
                result[frame - first] = value
        return result

    def close(self):
        if self.runtime is not None:
            self.runtime.close()
            self.runtime = None
