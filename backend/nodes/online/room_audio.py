"""A room consumes its scheduling player's audio without owning playlist credentials."""
import numpy as np
from backend.overrides.CNode import CNode
from backend.components.elements.parameters import DataElement


class RoomAudio(CNode):
    preview_samples = 2048
    workspace_side = 'left'
    nodeName = 'RoomAudio'
    ui = {'title': 'Room audio', 'description': 'Audio supplied by the player scheduling this room.',
          'category': 'player', 'fields': [], 'views': [
              {'kind': 'history', 'data': 'audio', 'label': 'Audio', 'series': ['Left', 'Right'], 'open': False},
              {'kind': 'meter', 'data': 'sample_rate', 'label': 'Sample rate', 'open': False},
              {'kind': 'meter', 'data': 'enqueue_token', 'label': 'Track change', 'open': False}]}

    def __init__(self, alias=None):
        super().__init__(self.nodeName, {name: {'io': 'out'} for name in ('audio', 'sample_rate', 'enqueue_token', 'genre')}, alias=alias)
        self.audio = DataElement(self, 'audio', np.zeros((0, 2), dtype=np.float32))
        self.sample_rate = DataElement(self, 'sample_rate', 44100)
        self.enqueue_token = DataElement(self, 'enqueue_token', 0)
        self.genre = DataElement(self, 'genre', '')

    def stream_value(self, name, element):
        if name != 'audio':
            return super().stream_value(name, element)
        audio = element.value
        stride = max(1, (len(audio) + self.preview_samples - 1) // self.preview_samples)
        return audio[::stride].T
