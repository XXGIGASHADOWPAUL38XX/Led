from copy import deepcopy
import numpy as np
from pydantic import TypeAdapter
from config import SEQUENCER_FRAME_MS
from ..runtime import Runtime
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
        outputs[key] = FIXTURE_OUTPUT.validate_python(spec)
    return outputs

def feed_room_audio(runtime, source, position, changed_track):
    for node in runtime.nodes.values():
        if node.nodeName == 'RoomAudio':
            node.sample_rate.value = source.rate
            if changed_track:
                node.audio.value = source.audio[int(position * source.rate):]
                node.enqueue_token.value += 1
        elif node.nodeName == 'StreamPlayer':
            node.publish_audio(source.at_rate(int(node.sample_rate.value)), position)
        elif node.nodeName == 'StreamMic':
            block = source.block(position, int(node.sample_rate.value), node.chunk.value.shape[0])
            node.chunk.value[:] = block.mean(axis=1)

class RoomPlayback:
    """An isolated graph that consumes the master's PCM without opening another audio device."""
    def __init__(self, catalog):
        self.runtime = Runtime(catalog, preview=True)
        self.clip_id = None
        self.signature = None
        self.bindings = {}
        self.error = ''
        self.last_block = None

    def activate(self, clip, template, discontinuity=False):
        clip_id = clip.id if clip else None
        signature = (clip.id, clip.templateId, tuple(sorted(clip.bindings.items()))) if clip else None
        if self.signature == signature and not discontinuity:
            return
        self.clip_id = clip_id
        self.signature = signature
        self.bindings = dict(clip.bindings) if clip else {}
        self.error = ''
        self.last_block = None
        try:
            self.runtime.load(deepcopy(template.graph.model_dump()) if template else {'nodes': [], 'connections': []}, replace=True)
            excluded = {node for node in self.runtime.nodes.values() if node.nodeName in HARDWARE}
            self.runtime.updates = [node for node in self.runtime.updates if node not in excluded]
        except (ValueError, TypeError, KeyError) as error:
            self.runtime.load({'nodes': [], 'connections': []}, replace=True)
            self.error = str(error)

    def tick(self, source, position, occurrence):
        key = (occurrence, int(position * 1000 / SEQUENCER_FRAME_MS))
        if key == self.last_block:
            return
        changed_track = self.last_block is None or self.last_block[0] != occurrence
        self.last_block = key
        feed_room_audio(self.runtime, source, position, changed_track)
        errors = self.runtime.tick()
        if errors:
            self.error = errors[0]['message']

    def status(self, room_id):
        return {'roomId': room_id, 'activeClipId': self.clip_id, 'error': self.error}

    def frame(self, room):
        by_fixture = {fixture: node for node, fixture in self.bindings.items()}
        values = []
        for fixture in room.fixtures:
            node_id = by_fixture.get(fixture.id)
            node = self.runtime.nodes.get(node_id) if not self.error else None
            signals = {name: node.stream_element(name).value if node is not None else np.zeros(shape)
                       for name, shape in fixture.signal_shapes().items()}
            values.append({'fixtureId': fixture.id, 'signals': signals})
        return {**self.status(room.id), 'values': values}

    def close(self):
        self.runtime.close()
