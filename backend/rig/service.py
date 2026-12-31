"""Validate and commit room and patch changes through the current room project."""
from hashlib import sha256

from backend.api.patch import diff
from backend.api.protocol import event
from backend.api.room_binding import RoomBinding
from backend.api.sequencer.models import ShowProject
from backend.dmx.patch import CompiledPatch, HardwarePatch

from .edits import edited_room
from .models import RigSnapshot
from .repository import LegacyPatches


class RigConflict(ValueError):
    pass


def revision(room):
    return sha256(room.model_dump_json().encode()).hexdigest()


class RigService:
    def __init__(self, server):
        self.server = server
        self.legacy = LegacyPatches(server.templates.root / 'hardware')
        self.history = {}

    def room(self, room_id):
        room = self.server.room_players.rooms.get(room_id)
        if room is None:
            raise KeyError(room_id)
        if room.hardwarePatch is not None:
            return room
        known = {fixture.id for fixture in room.fixtures if fixture.kind == 'gdtf'}
        entries = [entry for entry in self.legacy.read(room_id).entries if entry.fixtureId in known]
        return room.model_copy(update={'hardwarePatch': HardwarePatch(entries=entries)})

    def snapshot(self, room_id):
        room = self.room(room_id)
        current_revision = revision(room)
        history = self.history.get(room_id, ())
        return RigSnapshot(room=room, revision=current_revision, canUndo=bool(history and history[-1][0] == current_revision))

    @staticmethod
    def check_revision(room, expected):
        if revision(room) != expected:
            raise RigConflict('The rig changed. Refresh it and review your edit again.')

    def validate(self, room, previous):
        server = self.server
        output = server.dmx_output
        if output is not None and output.room.id == room.id and not output.done.is_set() and room != previous:
            raise RigConflict('Disarm DMX output before editing this rig.')
        CompiledPatch(room, room.hardwarePatch or HardwarePatch())
        binding = RoomBinding.for_room(room)
        runtime = server.runtime
        current = runtime.room_binding
        if current is not None and current.id == room.id and current != binding:
            removed = current.managed_specs().keys() - binding.managed_specs().keys()
            wired = {edge[side]['nodeId'] for edge in runtime.graph['connections'] for side in ('source', 'target')}
            for spec in runtime.graph['nodes']:
                wired.update(runtime._references([spec['parameters'], spec.get('transforms'), spec.get('transformGroups')]))
            if blocked := removed & wired:
                name = current.fixture_name(min(blocked))
                raise ValueError(f'{name} is wired in the active node template. Disconnect its connections before deleting it.')
            binding.project_fixtures(runtime.graph, current.managed_specs())

        projects = server.room_players
        previews = {player: self.project_with_room(player.project, room)
                    for player in projects.all() if player.room_id == room.id}
        if room.id in projects.saved:
            self.project_with_room(projects.saved[room.id], room)
        if previous is not None and previous.fixtures != room.fixtures:
            for id_ in projects.assets.paths():
                saved = projects.assets.read(id_)
                if saved.metadata.roomId == room.id:
                    self.project_with_room(saved.project, room)
        return binding, previews

    @staticmethod
    def project_with_room(project, room):
        if project.rooms == [room]:
            return project
        original = next((item for item in project.rooms if item.id == room.id), None)
        if original is not None:
            by_id = {fixture.id: fixture for fixture in room.fixtures}
            before = {fixture.id: fixture for fixture in original.fixtures}
            templates = {asset.id: asset for asset in project.templates}
            for clip in project.clips:
                if clip.roomId != room.id:
                    continue
                asset = templates[clip.templateId]
                for port, id_ in clip.bindings.items():
                    fixture = by_id.get(id_)
                    if fixture is None or fixture.output() != asset.outputs[port]:
                        raise ValueError(f'{before[id_].name} is used by a Player clip for “{asset.name}”.')
        candidate = project.model_copy(update={'rooms': [room]})
        return ShowProject.model_validate(candidate.model_dump())

    def preview(self, room_id, edit):
        previous = self.room(room_id)
        self.check_revision(previous, edit.revision)
        candidate = edited_room(previous, edit.operations)
        self.validate(candidate, previous)
        return candidate

    async def apply(self, room_id, edit):
        previous = self.room(room_id)
        self.check_revision(previous, edit.revision)
        await self.commit(edited_room(previous, edit.operations), previous)
        return self.snapshot(room_id)

    async def undo(self, room_id, expected):
        current = self.room(room_id)
        self.check_revision(current, expected)
        history = self.history.get(room_id, [])
        if not history or history[-1][0] != expected:
            raise RigConflict('There is no rig edit to undo.')
        await self.commit(history[-1][1], current, record=False)
        history.pop()
        return self.snapshot(room_id)

    async def replace_room(self, body):
        room_id = body.id
        previous = self.room(room_id) if room_id in self.server.room_players.rooms else None
        if previous is not None:
            known = {fixture.id for fixture in body.fixtures if fixture.kind == 'gdtf'}
            entries = [entry for entry in previous.hardwarePatch.entries if entry.fixtureId in known]
            body = body.model_copy(update={'hardwarePatch': HardwarePatch(entries=entries)})
        await self.commit(body, previous)
        return body

    async def commit(self, room, previous, *, record=True):
        if room == previous and self.server.room_players.rooms[room.id].hardwarePatch is not None:
            return
        binding, previews = self.validate(room, previous)
        server = self.server
        runtime = server.runtime
        before, base, old_binding = runtime.snapshot(), runtime.revision, runtime.room_binding
        players = server.room_players
        current = players.active(room.id)
        try:
            if old_binding is None and room.id == 'default' and room.fixtures:
                runtime.load(runtime.graph, room_id=room.id, binding=binding)
            elif old_binding is not None and old_binding.id == room.id and old_binding != binding:
                runtime.rebind_room(binding)
            if current is not None:
                project = previews.get(current) or self.project_with_room(current.project, room)
                current.replace(project, current.revision, record=False)
            elif players.projects is not None:
                players.projects.save(ShowProject(roomId=room.id, rooms=[room]))
        except (ValueError, TypeError, KeyError, OSError):
            if runtime.revision != base:
                runtime.room_binding = old_binding
                runtime.load(before['graph'], binding=old_binding)
                runtime.revision = base
            raise
        players.register(room)
        for player, project in previews.items():
            if player is not current and player.project != project:
                player.project = project
                player.revision += 1
                player._reconcile_rooms()
        if previous is not None and room != previous and record:
            history = self.history.get(room.id, [])
            self.history[room.id] = [*history[-19:], (revision(room), previous)]
        if runtime.revision != base:
            after = runtime.snapshot()
            message = ('graph.snapshot', after) if old_binding is None else ('graph.patch', diff(before, after, base))
            await server.broadcast(event(*message, runtime.revision))
            if old_binding is not None and old_binding.groups != binding.groups:
                history = server.router.history
                if history.discard_incompatible_groups(binding):
                    await server.broadcast(event('history.update', {'canUndo': bool(history.entries)}, runtime.revision))
        for player in {current, *previews} - {None}:
            await server.broadcast(event('show.snapshot', player.snapshot(), runtime.revision))
        await server.broadcast(event('templates.changed', {}, runtime.revision))
