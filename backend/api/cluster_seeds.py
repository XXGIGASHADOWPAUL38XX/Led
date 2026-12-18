"""Seed clustering from a finite decoded-audio window on an isolated worker graph."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import dataclass
import logging
from threading import Event

import numpy as np

from backend.components.elements.signal import isolated_signals
from backend.nodes.online.features.segment_clustering import OnsetIntervals
from backend.nodes.online.features.segment_fit import fit_intervals
from backend.nodes.online.stream.music_stem_runtime import track_stems
from backend.transforms.lookahead import chains


_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='cluster-seed')
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Target:
    node: str
    owner: str
    output: str
    frames: int
    mode: str
    cutoff: float


@dataclass
class SeedJob:
    span: object
    targets: tuple
    graph: dict
    needs_stems: bool
    cancelled: Event
    future: object = None
    results: dict = None


def analyze_seed(runtime_type, catalog, graph, player_id, span, targets, stems, cancelled,
                 offline_outputs=None, offline_results=None):
    with isolated_signals():
        runtime = runtime_type(catalog, preview=True, replay=True)
        try:
            runtime.load(graph, offline_outputs=offline_outputs)
            player = runtime.nodes[player_id]
            player.stem_snapshot = stems
            cursors = [OnsetIntervals() for _ in targets]
            intervals = [[] for _ in targets]
            outputs = [runtime.element(target.owner, target.output) for target in targets]
            length = min(max(target.frames for target in targets), span.last_frame - span.frame + 1)
            for offset in range(length):
                if cancelled.is_set():
                    return {}
                frame = span.frame + offset
                player.publish_frame(span.at_frame(frame), offline_results)
                errors = runtime.tick()
                if errors:
                    raise ValueError(f"{errors[0]['nodeId']}: {errors[0]['message']}")
                for target, output, cursor, found in zip(targets, outputs, cursors, intervals):
                    if offset < target.frames:
                        found.extend(cursor.advance(frame, np.asarray(output.value).reshape(1, -1)))
            results = {}
            for target, found in zip(targets, intervals):
                if cancelled.is_set():
                    return {}
                if found:
                    results[target.node] = (found, fit_intervals(found, target.mode, target.cutoff))
            return results
        finally:
            runtime.close()


class ClusterSeeds:
    def __init__(self, runtime):
        self.runtime = runtime
        self.jobs = {}

    def reset(self):
        for job in self.jobs.values():
            job.cancelled.set()
            if job.future is not None:
                job.future.cancel()
        self.jobs.clear()

    def plan(self, player, span, nodes):
        rate = int(player.sample_rate.value)
        specs = {spec['id']: spec for spec in self.runtime.graph['nodes']}
        ancestors, windows, targets = {player.name()}, {}, []
        for node in nodes:
            source = node.frames._value_source
            if source is None or node.name() in self.runtime.lookahead.microphone_inputs:
                continue
            owner, port = source.node.name(), source.name
            for name, _, steps in chains(specs[owner]):
                if name != port or not steps or steps[-1]['kind'] != 'window':
                    continue
                request = self.runtime.lookahead.requests.get((owner, port, len(steps) - 1))
                if request is None or request.player != player.name() or steps[-1]['start'] != 0:
                    continue
                ancestors.update(request.ancestors)
                windows[owner, port] = request.prefix
                frames = max(1, round(float(node.seed_seconds.value) * rate / span.stride))
                targets.append(Target(node.name(), owner, port, frames, node.mode.value, node.similarity_cutoff.value))
        if not targets:
            return None

        replay_nodes = []
        needs_stems = False
        for name, spec in specs.items():
            if name not in ancestors:
                continue
            spec = deepcopy(spec)
            if name == player.name():
                for field in ('audio_in', 'sample_rate_in', 'enqueue_token', 'user_callback'):
                    spec['parameters'].pop(field, None)
            for port in tuple(spec.get('transforms', {})):
                if (name, port) in windows:
                    spec['transforms'][port] = windows[name, port]
            for group in spec.get('transformGroups', ()):
                if (name, group['id']) in windows:
                    group['steps'] = windows[name, group['id']]
            needs_stems |= spec['type'] == 'MusicStems'
            replay_nodes.append(spec)

        edges = [edge for edge in self.runtime._connections
                 if edge['source']['nodeId'] in ancestors and edge['target']['nodeId'] in ancestors
                 and edge['target']['nodeId'] != player.name()]
        return SeedJob(span, tuple(targets), {'nodes': replay_nodes, 'connections': edges}, needs_stems, Event())

    def poll(self):
        if self.runtime.replay:
            return
        players = {}
        for node in self.runtime.nodes.values():
            if node.nodeName == 'SegmentClustering' and node.seed_seconds.value > 0:
                clock = node.frame_clock._value_source
                if clock is not None and clock.node.nodeName == 'StreamPlayer':
                    players.setdefault(clock.node, []).append(node)

        for player, nodes in players.items():
            span = player.pcm_span()
            if span is not None:
                self.prepare(player, span, nodes)

    def prepare(self, player, span, nodes):
        name = player.name()
        job = self.jobs.get(name)
        if job is not None and (job.span.audio is not span.audio or job.span.track_start != span.track_start):
            job.cancelled.set()
            if job.future is not None:
                job.future.cancel()
            job = None
        if job is None:
            job = self.plan(player, span.at_frame(0), nodes)
            self.jobs[name] = job
        if job is None:
            return

        if job.future is None and job.results is None:
            stems = None
            if job.needs_stems:
                archive = track_stems(player, span.audio)
                horizon = self.runtime.lookahead.upstream.get(name, 0)
                final = job.span.at_frame(job.span.frame + max(target.frames for target in job.targets) + horizon).end
                if not archive.prepare(job.span.start - player.chunk.value.shape[-1], final):
                    return
                stems = archive.snapshot()
            job.future = _executor.submit(analyze_seed, type(self.runtime), self.runtime.catalog, job.graph,
                                          name, job.span, job.targets, stems, job.cancelled,
                                          self.runtime.offline_outputs, player.offline.group_results)
        if job.future is not None and job.future.done():
            try:
                job.results = job.future.result()
            except Exception:
                logger.exception('Could not seed playlist clustering')
                job.results = {}
            job.future = None

    def _job_for(self, node):
        clock = node.frame_clock._value_source
        return self.jobs.get(clock.node.name()) if clock is not None else None

    def preparing(self, node):
        job = self._job_for(node)
        return job is not None and job.results is None and any(target.node == node.name() for target in job.targets)

    def result(self, node):
        job = self._job_for(node)
        return job.results.get(node.name()) if job is not None and job.results is not None else None
