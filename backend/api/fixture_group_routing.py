"""Compile group cables to runtime-only member connections."""
from backend.nodes.online.visual.fixture_group_node import FixtureGroupNode, GROUP_MEMBER_LIMIT


def fixture_group_connections(graph, catalog):
    nodes = {spec['id']: spec for spec in graph['nodes']}
    groups = {}
    assigned = set()
    for group_id, spec in nodes.items():
        if spec['type'] != FixtureGroupNode.nodeName:
            continue
        parameters = spec.get('parameters', {})
        members = parameters.get('members', [])
        if type(members) is not list or not 2 <= len(members) <= GROUP_MEMBER_LIMIT:
            raise ValueError('A fixture group requires 2–64 members')
        if any(type(member) is not str or member not in nodes for member in members):
            raise ValueError('A fixture group references an unknown fixture')
        if len(set(members)) != len(members) or assigned.intersection(members):
            raise ValueError('A fixture can only belong to one group')
        kinds = {catalog.classes[nodes[member]['type']].fixture_kind for member in members}
        if len(kinds) != 1 or None in kinds:
            raise ValueError('A group can only contain fixtures of one type')
        assigned.update(members)
        shapes = parameters.get('shapes')
        if type(shapes) is not dict or not shapes:
            raise ValueError('A fixture group requires a shared signal layout')
        groups[group_id] = (members, shapes)
    if not groups:
        return graph['connections']

    connections = list(graph['connections'])
    targets = {(edge['target']['nodeId'], edge['target']['element']) for edge in connections}
    for edge in graph['connections']:
        if edge['source']['nodeId'] in groups and edge['source']['element'] != 'position':
            raise ValueError('Fixture groups only expose their Position output')
        group_id, signal = edge['target']['nodeId'], edge['target']['element']
        if group_id not in groups:
            continue
        members, shapes = groups[group_id]
        if signal not in shapes:
            raise ValueError(f'Unknown fixture group input: {signal}')
        for index, member in enumerate(members):
            if (member, signal) in targets or signal in nodes[member].get('parameters', {}):
                raise ValueError(f'{member} already has a direct {signal} input. Disconnect it before wiring the group.')
            connections.append({
                'id': f'{edge["id"]}/@fixture-group/{index}',
                'source': {'nodeId': group_id, 'element': FixtureGroupNode.column_port(signal, index)},
                'target': {'nodeId': member, 'element': signal},
            })
    return connections
