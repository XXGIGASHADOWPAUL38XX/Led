from dataclasses import dataclass
from time import monotonic
import numpy as np
from pydantic import TypeAdapter
from config import SEQUENCER_FRAME_MS
from backend.nodes.online.stream.music_stem_runtime import CACHE_CHUNKS, CHUNK, RATE as MUSIC_STEM_RATE
from ..runtime import Runtime
from ..room_binding import RoomBinding
from .models import FixtureOutput

HARDWARE = {'SCPlaylistPlayer', 'StreamPlayer', 'StreamMic', 'ESP32'}
FIXTURE_OUTPUT = TypeAdapter(FixtureOutput)


def fixture_outputs(runtime):
    outputs = {}
    for key, node in runtime.nodes.items():
        kind = node.fixture_kind
        if kind is None:
            continue
        spec = {'kind': kind}
        if kind == 'leds_band':
            spec['numberPoints'] = int(node.number_points.value)
        elif kind == 'led_video_panel':
            spec.update(rows=int(node.rows.value), columns=int(node.columns.value))
        elif kind == 'gdtf':
            spec['shapes'] = node.input_shapes
        outputs[key] = FIXTURE_OUTPUT.validate_python(spec)
    return outputs

def feed_room_audio(runtime, source, position, changed_track, offline_results=None):
    for node in runtime.nodes.values():
        if node.nodeName == 'RoomAudio':
            node.sample_rate.value = source.rate
            if changed_track:
                node.audio.value = source.audio[int(position * source.rate):]
                node.genre.value = source.genre
                node.enqueue_token.value += 1
        elif node.nodeName == 'StreamPlayer':
            node.publish_audio(source.at_rate(int(node.sample_rate.value)), position, discontinuity=changed_track,
                               original=(source.audio, source.rate), genre=source.genre, offline_results=offline_results)
        elif node.nodeName == 'StreamMic':
            block = source.block(position, int(node.sample_rate.value), node.chunk.value.shape[0])
            node.chunk.value[:] = block.mean(axis=1)

def analysis_hop(runtime):
    return min((int(node.analysis_hop_ms.value) for node in runtime.nodes.values()
                if node.nodeName == 'StreamPlayer'), default=SEQUENCER_FRAME_MS)


def manages_analysis(runtime, hop):
    return hop < SEQUENCER_FRAME_MS or any(node.nodeName == 'MusicStems' for node in runtime.nodes.values())


@dataclass(frozen=True)
class AnalysisProgress:
    frame: int
    errors: list


def advance_room_analysis(runtime, source, position, previous, current, reset, hop, offline_results=None):
    """Advance due analysis frames while leaving time for the next UI frame."""
    first = current if reset or previous is None else previous + 1
    stem_nodes = [node for node in runtime.nodes.values() if node.nodeName == 'MusicStems']
    if stem_nodes and (current - first + 1) * round(MUSIC_STEM_RATE * hop / 1000) > CHUNK * (CACHE_CHUNKS - 2):
        first, reset = current, True
    last = min(current, first + max(1, 2 * SEQUENCER_FRAME_MS // hop) - 1)
    ready = True
    for node in stem_nodes:
        player = node.player()
        if player is None or player.sample_rate.value != MUSIC_STEM_RATE:
            continue
        rate = int(player.sample_rate.value)
        audio = source.at_rate(rate)
        horizon = runtime.lookahead.upstream.get(player.name(), 0)
        stride = round(rate * hop / 1000)
        available = node.prepare(player, audio, first * stride, (last + horizon + 1) * stride)
        ready = ready and available
    if not ready:
        return None
    if hop == SEQUENCER_FRAME_MS and not stem_nodes:
        feed_room_audio(runtime, source, position, reset, offline_results)
        return AnalysisProgress(current, runtime.tick())

    errors = []
    deadline = monotonic() + SEQUENCER_FRAME_MS / 2000
    for frame in range(first, last + 1):
        feed_room_audio(runtime, source, frame * hop / 1000, reset and frame == first, offline_results)
        errors.extend(runtime.tick())
        if monotonic() >= deadline:
            return AnalysisProgress(frame, errors)
    return AnalysisProgress(last, errors)


def poll_analysis(runtime):
    runtime.cluster_seeds.poll()
    completed = [node for node in runtime.nodes.values()
                 if node.nodeName == 'SegmentClustering' and node not in runtime.failed
                 and (node.fit_ready() or runtime.cluster_seeds.result(node) is not None
                      and runtime.cluster_seeds.result(node) is not node.seed)]
    return runtime.tick(completed) if completed else []


class RoomPlayback:
    """An isolated graph that consumes the master's PCM without opening another audio device."""
    def __init__(self, catalog):
        self.runtime = Runtime(catalog, preview=True)
        self.clip_id = None
        self.signature = None
        self.bindings = {}
        self.error = ''
        self.last_block = None

    def activate(self, clip, template, discontinuity=False, *, offline_outputs=None, room=None):
        clip_id = clip.id if clip else None
        signature = (clip.id, clip.templateId, tuple(sorted(clip.bindings.items())), offline_outputs, room) if clip else None
        if self.signature == signature and not discontinuity:
            return
        self.clip_id = clip_id
        self.signature = signature
        self.bindings = dict(clip.bindings) if clip else {}
        self.error = ''
        self.last_block = None
        try:
            graph = template.graph.model_dump() if template else {'nodes': [], 'connections': []}
            if room is not None and any(edge['source']['element'] == 'position' for edge in graph['connections']):
                graph = RoomBinding.for_room(room).refresh_positions(graph)
            self.runtime.load(graph, replace=True, offline_outputs=offline_outputs)
            excluded = {node for node in self.runtime.nodes.values() if node.nodeName in HARDWARE}
            self.runtime.updates = [node for node in self.runtime.updates if node not in excluded]
        except (ValueError, TypeError, KeyError) as error:
            self.runtime.load({'nodes': [], 'connections': []}, replace=True)
            self.error = str(error)

    def tick(self, source, position, occurrence, offline_results=None):
        hop = analysis_hop(self.runtime)
        key = (occurrence, int(position * 1000 / hop))
        if key == self.last_block:
            self._apply_errors(poll_analysis(self.runtime))
            return
        previous = self.last_block
        reset = previous is None or previous[0] != occurrence or key[1] < previous[1]
        progress = advance_room_analysis(self.runtime, source, position, previous[1] if previous else None,
                                         key[1], reset, hop, offline_results)
        if progress is None:
            self._apply_errors(poll_analysis(self.runtime))
            return
        self.last_block = (occurrence, progress.frame)
        self._apply_errors(progress.errors)

    def _apply_errors(self, errors):
        if errors:
            self.error = errors[0]['message']

    def status(self, room_id):
        return {'roomId': room_id, 'activeClipId': self.clip_id, 'error': self.error}

    def frame(self, room, *, bound_only=False):
        by_fixture = {fixture: node for node, fixture in self.bindings.items()}
        values = []
        for fixture in room.fixtures:
            node_id = by_fixture.get(fixture.id)
            node = self.runtime.nodes.get(node_id) if not self.error else None
            if bound_only and node is None:
                continue
            signals = {name: node.stream_element(name).value if node is not None else np.zeros(shape)
                       for name, shape in fixture.signal_shapes().items()}
            values.append({'fixtureId': fixture.id, 'signals': signals})
        return {**self.status(room.id), 'values': values}

    def close(self):
        self.runtime.close()
