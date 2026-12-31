"""Apply a batch to a room draft, leaving persistence to the caller."""
from backend.api.sequencer.models import ProfileFixture, ShowRoom
from backend.dmx.patch import HardwarePatch

from .addressing import next_addresses


def edited_room(room, operations):
    fixtures = {fixture.id: fixture for fixture in room.fixtures}
    groups = list(room.fixtureGroups)
    entries = {entry.fixtureId: entry for entry in (room.hardwarePatch or HardwarePatch()).entries}

    def find(ids):
        if len(set(ids)) != len(ids):
            raise ValueError('Select each fixture once')
        unknown = set(ids) - fixtures.keys()
        if unknown:
            raise ValueError(f'Fixture no longer exists: {min(unknown)}')
        return [fixtures[id_] for id_ in ids]

    for operation in operations:
        match operation.kind:
            case 'rename':
                for fixture in find(list(operation.names)):
                    name = operation.names[fixture.id].strip()
                    if not name:
                        raise ValueError('Enter a fixture name')
                    fixtures[fixture.id] = fixture.model_copy(update={'name': name})
            case 'patch':
                selected = find([entry.fixtureId for entry in operation.entries])
                if any(fixture.kind != 'gdtf' for fixture in selected):
                    raise ValueError('Choose fixtures with GDTF profiles to assign addresses')
                entries.update((entry.fixtureId, entry) for entry in operation.entries)
            case 'autoPatch':
                selected = find(operation.fixtureIds)
                if any(fixture.kind != 'gdtf' for fixture in selected):
                    raise ValueError('Choose fixtures with GDTF profiles to assign addresses')
                retained = [entry for id_, entry in entries.items() if id_ not in operation.fixtureIds]
                assigned = next_addresses(fixtures, selected, retained, operation.universe, operation.start)
                entries.update((entry.fixtureId, entry) for entry in assigned)
            case 'unpatch' | 'delete':
                find(operation.fixtureIds)
                removed = set(operation.fixtureIds)
                for id_ in removed:
                    entries.pop(id_, None)
                if operation.kind == 'delete':
                    fixtures = {id_: item for id_, item in fixtures.items() if id_ not in removed}
                    memberships = [(group, [id_ for id_ in group.fixtureIds if id_ not in removed]) for group in groups]
                    groups = [group.model_copy(update={'fixtureIds': ids}) for group, ids in memberships if len(ids) >= 2]
            case 'add':
                for fixture in operation.fixtures:
                    if fixture.id in fixtures:
                        raise ValueError(f'Fixture ID already exists: {fixture.id}')
                    fixtures[fixture.id] = fixture
            case 'replace':
                hardware = operation.model_dump(exclude={'kind', 'fixtureIds'})
                for fixture in find(operation.fixtureIds):
                    fixtures[fixture.id] = ProfileFixture.model_validate({
                        **hardware, 'id': fixture.id, 'name': fixture.name, 'position': fixture.position,
                        'rotation': fixture.model_dump().get('rotation', [0, 0, 0]),
                    })
    return ShowRoom.model_validate({
        **room.model_dump(), 'fixtures': list(fixtures.values()), 'fixtureGroups': groups,
        'hardwarePatch': HardwarePatch(entries=list(entries.values())),
    })
