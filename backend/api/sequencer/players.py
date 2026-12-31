"""Independent player state per room; shared processing catalog and room definitions."""
from backend.nodes.offline.pipeline import read_asset, result_inputs

from .engine import Sequencer
from .models import ShowRoom, ShowProject
from .offline_analysis import PreparedOfflinePipeline
from .track_timing import (
    METER_TEMPLATE, RETIRED_SECTION_TEMPLATES, SECTION_TEMPLATE, SPECTRUM_TEMPLATE, TEMPO_TEMPLATE,
    default_timing_stages, spectrum_stage,
)
from ..protocol import from_json
from ..room_binding import RoomBinding


class RoomPlayers:
    def __init__(self, runtime, templates, projects=None):
        self.runtime, self.templates = runtime, templates
        self.rooms = {'default': ShowRoom(id='default', name='Default room')}
        self.instances = {}
        self.named = {}
        self.assets = None
        self.projects = projects
        self.saved = {}
        self.playlist_repository = None

    def register(self, room):
        self.rooms[room.id] = room
        self.runtime.room_bindings[room.id] = RoomBinding.for_room(room)

    def load_projects(self):
        if self.projects is None:
            return
        for project in self.projects.load():
            self.register(project.rooms[0])
            self.saved[project.roomId] = project

    def with_default_pipeline(self, project):
        library = self.runtime.catalog.offline_library
        if 'offlineStages' not in project.model_fields_set:
            return project.model_copy(update={'offlineStages': default_timing_stages(library)})
        if library is None:
            return project
        paths = library.paths()
        section_inputs = ({node.id for node in result_inputs(read_asset(library, SECTION_TEMPLATE).graph)}
                          if SECTION_TEMPLATE in paths else set())
        by_id = {stage.id: stage for stage in project.offlineStages}
        stages = []
        for stage in project.offlineStages:
            if SECTION_TEMPLATE in paths and stage.templateId in RETIRED_SECTION_TEMPLATES and stage.templateId not in paths:
                stage = stage.model_copy(update={'templateId': SECTION_TEMPLATE})
            if stage.templateId == SECTION_TEMPLATE and stage.inputs.keys() != section_inputs and 'bar-starts' in stage.inputs:
                bar = stage.inputs['bar-starts']
                meter = by_id.get(bar.stageId)
                if section_inputs == {'bar-starts', 'beat-starts'} and meter and 'beat-starts' in meter.inputs:
                    stage = stage.model_copy(update={'inputs': {'bar-starts': bar, 'beat-starts': meter.inputs['beat-starts']}})
                elif section_inputs == {'bar-starts', 'beat-offset'} and 'beat-offset' not in stage.inputs:
                    stage = stage.model_copy(update={'inputs': {
                        'bar-starts': bar, 'beat-offset': bar.model_copy(update={'resultName': 'Beat offset'}),
                    }})
            if stage.templateId == SPECTRUM_TEMPLATE and stage.inputs.keys() == {'beat-starts'}:
                updated = spectrum_stage(library, stage.inputs['beat-starts'].stageId)
                if updated is not None and not updated.inputs:
                    stage = stage.model_copy(update={'inputs': {}})
            stages.append(stage)
        template_ids = [stage.templateId for stage in stages]
        if template_ids == [TEMPO_TEMPLATE, METER_TEMPLATE, SECTION_TEMPLATE]:
            spectrum = spectrum_stage(library, stages[0].id)
            if spectrum is not None and spectrum.id not in {stage.id for stage in stages}:
                stages.append(spectrum)
        elif template_ids == [TEMPO_TEMPLATE, METER_TEMPLATE, SPECTRUM_TEMPLATE, SECTION_TEMPLATE]:
            spectrum, section = stages[-2:]
            if all(binding.stageId != spectrum.id for binding in section.inputs.values()):
                stages[-2:] = [section, spectrum]
        return project if stages == project.offlineStages else project.model_copy(update={'offlineStages': stages})

    def active(self, room_id):
        if room_id in self.saved:
            return self.get(room_id)
        return self.instances.get(room_id)

    def all(self):
        return (*self.instances.values(), *self.named.values())

    def choices(self):
        current = [{"name": self.get(room_id).project.name if room_id in self.instances else self.saved[room_id].name,
                    "roomId": room_id, "playerId": None}
                   for room_id in sorted(self.instances.keys() | self.saved.keys())]
        saved = [{"name": entry.metadata.name, "roomId": entry.metadata.roomId, "playerId": entry.id}
                 for entry in self.assets.entries()] if self.assets is not None else []
        return current + saved

    def get(self, room_id, player_id=None):
        if room_id not in self.rooms:
            raise ValueError('Unknown room. Create or load the room first.')
        instances = self.instances if player_id is None else self.named
        key = room_id if player_id is None else player_id
        if key in instances:
            player = instances[key]
            if player.room_id != room_id:
                raise ValueError('The selected player belongs to a different room')
            room = self.rooms[room_id]
            if player_id is not None and player.project.rooms != [room]:
                player.replace(player.project.model_copy(update={'rooms': [room]}), player.revision, record=False)
            return player
        asset = None
        if player_id is not None:
            try:
                asset = self.assets.read(player_id)
            except (KeyError, FileNotFoundError):
                raise ValueError('Unknown saved player') from None
            if asset.metadata.roomId != room_id:
                raise ValueError('The selected player belongs to a different room')
        player = Sequencer(self.runtime, self.templates, room_id=room_id, room_catalog=self.rooms, player_id=player_id)
        player.music.playlist_repository = lambda: self.playlist_repository
        if asset is None:
            project = self.saved.pop(room_id, player.project)
        else:
            project = ShowProject.model_validate(from_json(asset.project.model_dump()))
            project = project.model_copy(update={'roomId': room_id, 'rooms': [self.rooms[room_id]]})
        project = self.with_default_pipeline(project)
        if project != player.project:
            try:
                player.replace(project, player.revision, record=False)
            except (ValueError, TypeError, KeyError) as error:
                if asset is not None:
                    player.close()
                    raise ValueError(f'Could not open saved player: {error}') from error
                player.error = f'Could not restore room player: {error}'
        if asset is not None:
            def save_named(project):
                metadata = asset.metadata.model_copy(update={'name': project.name, 'author': project.author})
                self.assets.write(player_id, asset.model_copy(update={'metadata': metadata, 'project': project}))
            player.save_project = save_named
        elif self.projects is not None:
            player.save_project = self.projects.save
        instances[key] = player
        return player

    def restore(self, saved):
        project = ShowProject.model_validate(from_json(self.with_default_pipeline(saved.project).model_dump()))
        room_id = saved.metadata.roomId
        if project.roomId not in (None, room_id):
            raise ValueError("Player file metadata and room do not match")
        room = next((room for room in project.rooms if room.id == room_id), None)
        if room is None:
            raise ValueError("The player file does not contain its assigned room")
        project = project.model_copy(update={"name": saved.metadata.name, "author": saved.metadata.author})
        current_room = self.rooms.get(room_id)
        if current_room is not None and current_room.hardwarePatch is not None:
            room = current_room
            project = ShowProject.model_validate({
                **project.model_dump(), 'rooms': [room], 'roomId': room_id,
                'clips': [clip for clip in project.clips if clip.roomId == room_id],
                'templates': [template for template in project.templates if template.roomId in (None, room_id)],
            })
        plan = PreparedOfflinePipeline.build(self.runtime.catalog.offline_library, project.offlineStages)
        project = self.get("default")._bound_project(project, room_id=room_id, offline_outputs=plan.ports)
        self.register(room)
        player = self.get(room_id)
        snapshot = player.replace(project, player.revision, reset=True)
        return player.start_playlist_analysis() if project.tracks else snapshot

    def close(self):
        for player in self.all():
            player.close()
