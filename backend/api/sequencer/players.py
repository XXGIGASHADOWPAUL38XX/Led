"""Independent player state per room; shared processing catalog and room definitions."""
from .engine import Sequencer
from .models import ShowRoom, ShowProject
from ..protocol import from_json
from ..room_binding import RoomBinding


class RoomPlayers:
    def __init__(self, runtime, templates, projects=None):
        self.runtime, self.templates = runtime, templates
        self.rooms = {'default': ShowRoom(id='default', name='Default room')}
        self.instances = {}
        self.projects = projects
        self.saved = {}

    def register(self, room):
        self.rooms[room.id] = room
        self.runtime.room_bindings[room.id] = RoomBinding.for_room(room)

    def load_projects(self):
        if self.projects is None:
            return
        for project in self.projects.load():
            self.register(project.rooms[0])
            self.saved[project.roomId] = project

    def active(self, room_id):
        if room_id in self.saved:
            return self.get(room_id)
        return self.instances.get(room_id)

    def get(self, room_id):
        if room_id not in self.rooms:
            raise ValueError('Unknown room. Create or load the room first.')
        if room_id not in self.instances:
            player = Sequencer(self.runtime, self.templates,
                room_id=room_id, room_catalog=self.rooms)
            project = self.saved.pop(room_id, None)
            if project is not None:
                try:
                    player.replace(project, player.revision, record=False)
                except (ValueError, TypeError, KeyError) as error:
                    player.error = f'Could not restore room player: {error}'
            if self.projects is not None:
                player.save_project = self.projects.save
            self.instances[room_id] = player
        return self.instances[room_id]

    def restore(self, saved):
        project = ShowProject.model_validate(from_json(saved.project.model_dump()))
        room_id = saved.metadata.roomId
        if project.roomId not in (None, room_id):
            raise ValueError("Player file metadata and room do not match")
        room = next((room for room in project.rooms if room.id == room_id), None)
        if room is None:
            raise ValueError("The player file does not contain its assigned room")
        project = project.model_copy(update={"name": saved.metadata.name, "author": saved.metadata.author})
        project = self.get("default")._bound_project(project, room_id=room_id)
        self.register(room)
        player = self.get(room_id)
        return player.replace(project, player.revision, reset=True)

    def close(self):
        for player in self.instances.values():
            player.close()
