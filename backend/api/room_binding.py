"""Room ownership and migration of legacy template playlist outputs."""
from copy import deepcopy
from dataclasses import dataclass


@dataclass(frozen=True)
class RoomBinding:
    id: str

    @property
    def node_id(self):
        return f'room-audio:{self.id}'

    def normalize(self, graph):
        graph = deepcopy(graph)
        sources = [node for node in graph['nodes'] if node['type'] in ('SCPlaylistPlayer', 'RoomAudio')]
        if len(sources) > 1:
            raise ValueError('Choose one audio source before assigning a room')
        previous = sources[0]['id'] if sources else self.node_id
        if any(node['id'] == self.node_id and node['type'] not in ('SCPlaylistPlayer', 'RoomAudio') for node in graph['nodes']):
            raise ValueError('The room audio ID conflicts with another node')

        def references(value):
            if type(value) is dict:
                if set(value) in ({'nodeId'}, {'nodeId', 'element'}):
                    return {**value, 'nodeId': self.node_id if value['nodeId'] == previous else value['nodeId']}
                return {key: references(child) for key, child in value.items()}
            if type(value) is list:
                return [references(child) for child in value]
            return value

        graph = references(graph)
        graph['nodes'] = [node for node in graph['nodes'] if node['type'] not in ('SCPlaylistPlayer', 'RoomAudio')]
        graph['nodes'].insert(0, {'id': self.node_id, 'type': 'RoomAudio',
            'position': sources[0].get('position', [0, 0]) if sources else [0, 0], 'parameters': {}})
        return graph

    def validate(self, graph):
        sources = [node for node in graph['nodes'] if node['type'] in ('SCPlaylistPlayer', 'RoomAudio')]
        if len(sources) != 1 or sources[0]['id'] != self.node_id or sources[0]['type'] != 'RoomAudio' or sources[0].get('parameters'):
            raise ValueError('The room audio source cannot be removed, duplicated, or configured')
