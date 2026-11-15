"""A room consumes its scheduling player's audio without owning playlist credentials."""
import numpy as np
from backend.overrides.CNode import CNode
from backend.components.elements.parameters import DataElement


class RoomAudio(CNode):
    nodeName = 'RoomAudio'
    ui = {'title': 'Room audio', 'description': 'Audio supplied by the player scheduling this room.',
          'category': 'player', 'fields': [], 'views': [
              {'kind': 'history', 'data': 'audio', 'label': 'Audio', 'open': False},
              {'kind': 'meter', 'data': 'sample_rate', 'label': 'Sample rate', 'open': False},
              {'kind': 'meter', 'data': 'enqueue_token', 'label': 'Track change', 'open': False}]}

    def __init__(self, alias=None):
        super().__init__(self.nodeName, {name: {'io': 'out'} for name in ('audio', 'sample_rate', 'enqueue_token')}, alias=alias)
        self.audio = DataElement(self, 'audio', np.zeros((0, 2), dtype=np.float32))
        self.sample_rate = DataElement(self, 'sample_rate', 44100)
        self.enqueue_token = DataElement(self, 'enqueue_token', 0)
