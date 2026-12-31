"""Project a room's audio source and physical fixture ports into its node graphs."""
from copy import deepcopy
from dataclasses import dataclass
from backend.nodes.online.visual.fixture_group_node import FixtureGroupNode
from backend.nodes.online.visual.fixture_node import FixtureNode

LEGACY_HARDWARE = {
    "MovingHeadBeam", "MovingHeadSpot", "MovingHeadWash", "LaserProjector", "PrismLaser",
    "RoomStrobe", "RoomHazer", "SolIBlinder",
}


@dataclass(frozen=True)
class RoomBinding:
    id: str
    fixtures: tuple[tuple[str, str, str, dict], ...] | None = None
    groups: tuple[tuple[str, str, str, dict], ...] = ()

    @classmethod
    def for_room(cls, room):
        fixtures = {fixture.id: fixture for fixture in room.fixtures}
        groups = tuple(
            (group.id, group.name, FixtureGroupNode.nodeName,
             {'members': list(group.fixtureIds),
              'positions': [list(axis) for axis in zip(*(fixtures[member].position for member in group.fixtureIds))],
              'shapes': {name: list(shape) for name, shape in fixtures[group.fixtureIds[0]].signal_shapes().items()}})
            for group in room.fixtureGroups
        )
        return cls(room.id, tuple((fixture.id, fixture.name, fixture.node_type, fixture.node_parameters())
                                  for fixture in room.fixtures), groups)

    @property
    def node_id(self):
        return f'room-audio:{self.id}'

    def fixture_specs(self):
        return self.specifications(self.fixtures or ())

    @staticmethod
    def specifications(elements):
        return {
            fixture_id: {'id': fixture_id, 'type': node_type, 'position': [0, 0], 'parameters': parameters.copy()}
            for fixture_id, _, node_type, parameters in elements
        }

    def managed_specs(self):
        return {**self.specifications(self.groups), **self.fixture_specs()}

    def owns(self, node_id):
        return node_id == self.node_id or self.fixture_name(node_id) is not None

    def fixture_name(self, node_id):
        return next((name for fixture_id, name, _, _ in (*self.groups, *(self.fixtures or ())) if fixture_id == node_id), None)

    def changed_wired_group(self, graph):
        if self.fixtures is None:
            return None
        wired = {edge['target']['nodeId'] for edge in graph['connections']}
        wired.update(edge['source']['nodeId'] for edge in graph['connections'] if edge['source']['element'] == 'position')
        groups = self.specifications(self.groups)
        for node in graph['nodes']:
            if node['type'] != FixtureGroupNode.nodeName or node['id'] not in wired:
                continue
            current = groups.get(node['id'])
            if current is None:
                return node['id']
            previous, latest = node['parameters'], current['parameters']
            if previous['members'] != latest['members'] or any(
                latest['shapes'].get(name) != shape for name, shape in previous['shapes'].items()
            ):
                return node['id']
        return None

    def normalize(self, graph, *, retired=()):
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
                return {key: child if key == 'subgraph' else references(child) for key, child in value.items()}
            if type(value) is list:
                return [references(child) for child in value]
            return value

        graph = references(graph)
        graph['nodes'] = [node for node in graph['nodes'] if node['type'] not in ('SCPlaylistPlayer', 'RoomAudio')]
        graph['nodes'].insert(0, {'id': self.node_id, 'type': 'RoomAudio',
            'position': sources[0].get('position', [0, 0]) if sources else [0, 0], 'parameters': {}})
        return self.project_fixtures(graph, retired)

    def migrate_hardware(self, graph):
        """Replace only hardware nodes already present in a saved room graph."""
        fixtures = self.fixture_specs()
        replacement = {}
        for node in graph['nodes']:
            target = fixtures.get(node['id'])
            if target is not None and target['type'] == FixtureNode.nodeName and node['type'] in LEGACY_HARDWARE | {FixtureNode.nodeName}:
                next_spec = {**target, 'position': node.get('position', [0, 0])}
                if node != next_spec:
                    replacement[node['id']] = next_spec
        if not replacement:
            return graph
        changed_group = self.changed_wired_group(graph)
        if changed_group:
            raise ValueError(f'Fixture group {self.fixture_name(changed_group)} has cables for a different control layout.')
        return {**graph, 'nodes': [replacement.get(node['id'], node) for node in graph['nodes']]}

    def project_fixtures(self, graph, retired=()):
        graph = self.migrate_hardware(graph)
        changed_group = self.changed_wired_group(graph)
        if changed_group is not None:
            name = self.fixture_name(changed_group) or changed_group
            raise ValueError(f'Fixture group {name} has cables for a different member layout. Disconnect those cables or restore that layout.')
        fixtures = self.managed_specs()
        removed = set(retired) - fixtures.keys()
        for node in graph['nodes']:
            node_id = node['id']
            if node_id in fixtures:
                node_type = 'LedsNode' if node['type'] == 'BarGraphChart' else node['type']
                if node_type != fixtures[node_id]['type']:
                    raise ValueError(f'The room fixture ID conflicts with node {node_id}')
            if self.fixtures is not None and node_id not in fixtures and (
                node_id.startswith(('room-fixture:', 'room-group:')) or node['type'] == FixtureGroupNode.nodeName
            ):
                removed.add(node_id)
        graph['nodes'] = [node for node in graph['nodes'] if node['id'] not in (fixtures.keys() | removed)]
        graph['nodes'].extend(fixtures.values())
        graph['connections'] = [edge for edge in graph['connections']
                                if not removed.intersection((edge['source']['nodeId'], edge['target']['nodeId']))]
        return graph

    def refresh_positions(self, graph):
        """Refresh geometry for a saved player graph without replacing its fixture signals."""
        if self.changed_wired_group(graph) is not None:
            raise ValueError('The fixture group layout changed. Reconnect its motion inputs in the template.')
        fixtures = self.managed_specs()
        for node in graph['nodes']:
            fixture = fixtures.get(node['id'])
            if fixture is not None and 'positions' in fixture['parameters']:
                node['parameters']['positions'] = fixture['parameters']['positions']
        return graph

    def validate(self, graph):
        sources = [node for node in graph['nodes'] if node['type'] in ('SCPlaylistPlayer', 'RoomAudio')]
        if len(sources) != 1 or sources[0]['id'] != self.node_id or sources[0]['type'] != 'RoomAudio' or sources[0].get('parameters'):
            raise ValueError('The room audio source cannot be removed, duplicated, or configured')
        nodes = {node['id']: node for node in graph['nodes']}
        for node_id, fixture in self.managed_specs().items():
            node = nodes.get(node_id)
            if node != fixture:
                raise ValueError(f'Edit fixture {self.fixture_name(node_id)} in /room. Its connections must match its input shapes.')
