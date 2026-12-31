import hashlib
import json
import time
from sounddevice import PortAudioError
from uuid import uuid4
from config import SEQUENCER_FRAME_MS
from ..protocol import decode, to_json
from ..runtime import Runtime
from .audio import ShowAudioOutput
from backend.nodes.online.stream.music_stem_runtime import RATE as MUSIC_STEM_RATE
from .music import MusicLibrary, SequencerPlaylist, source_definition
from .offline_analysis import PlayerOfflineAnalysis, PreparedOfflinePipeline
from .models import ShowProject, ShowTemplate, ShowControl
from ..schemas import Graph, TemplateMetadata
from ..room_binding import RoomBinding
from .runtime import RoomPlayback, advance_room_analysis, analysis_hop, feed_room_audio, fixture_outputs, manages_analysis, poll_analysis


def graph_digest(graph):
    return hashlib.sha256(json.dumps(to_json(graph.model_dump()), sort_keys=True, separators=(',', ':')).encode()).hexdigest()


class Sequencer:
    """One music clock, immutable project revisions, and independent processing per room."""
    def __init__(self, workspace, templates, clock=time.monotonic, output=None, *, room_id="default", room_catalog=None, player_id=None):
        self.workspace = workspace
        self.templates = templates
        self.clock = clock
        self.output = output if output is not None else ShowAudioOutput()
        self.music = MusicLibrary(workspace)
        self.room_id = room_id
        self.player_id = player_id
        self.save_project = None
        self.room_catalog = room_catalog if room_catalog is not None else {room.id: room for room in ShowProject().rooms}
        self.project = ShowProject(roomId=room_id, rooms=[self.room_catalog[room_id]])
        self.revision = 0
        self.epoch = 0
        self.history = []
        self.playing = False
        self.position = 0.0
        self.started_at = clock()
        self.volume = 1.0
        self.monitor_selection = None
        self.offline_monitor = None
        self.offline_analysis = None
        self.audition_track = None
        self.offline_pipeline = PlayerOfflineAnalysis()
        self.pending_playlist = None
        self.waiting_for_offline = False
        self.monitor_ready = False
        self.error = ''
        self.rooms = {}
        self.prefetched = {}
        self.current_music = None
        self.workspace_block = None
        self.workspace_graph = None
        self.validated = {}
        self._reconcile_rooms()

    @property
    def duration(self):
        return sum(track.durationMs for track in self.project.tracks)

    def current_position(self):
        elapsed = max(0, self.clock() - self.started_at) * 1000 if self.playing else 0
        return min(self.duration, self.position + elapsed)

    def locate(self, position):
        start = 0
        for track in self.project.tracks:
            if position < start + track.durationMs:
                return track, position - start
            start += track.durationMs
        return None, 0

    def check_revision(self, revision):
        if revision != self.revision:
            raise ValueError('The show changed in another operation. Reload and retry.')

    def _reconcile_rooms(self):
        for playback in self.prefetched.values():
            playback.close()
        self.prefetched.clear()
        self.workspace.room_bindings.update({room.id: RoomBinding.for_room(room) for room in self.project.rooms})
        wanted = {room.id for room in self.project.rooms}
        for room_id in list(self.rooms):
            if room_id not in wanted:
                self.rooms.pop(room_id).close()
        for room_id in wanted:
            if room_id not in self.rooms:
                self.rooms[room_id] = RoomPlayback(self.workspace.catalog)

    def validate_template(self, template, offline_outputs=None):
        if graph_digest(template.graph) != template.id:
            raise ValueError('Template content does not match its saved version')
        if template.roomId is not None:
            RoomBinding(template.roomId).validate(template.graph.model_dump())
        if offline_outputs == self.offline_pipeline.plan.ports and self.validated.get(template.id) == template.outputs:
            return
        runtime = Runtime(self.workspace.catalog, preview=True)
        try:
            runtime.load(template.graph.model_dump(), offline_outputs=offline_outputs)
            outputs = fixture_outputs(runtime)
            if template.outputs != outputs:
                raise ValueError('Template fixture output definitions do not match its graph')
            if offline_outputs == self.offline_pipeline.plan.ports:
                self.validated[template.id] = outputs
        finally:
            runtime.close()

    def _bound_project(self, project, room_id=None, offline_outputs=None):
        """Split legacy shared assets by room and discard embedded playlist credentials."""
        assigned_room = self.room_id if room_id is None else room_id
        if project.roomId is not None and project.roomId != assigned_room:
            raise ValueError(f"This player belongs to room {project.roomId}; open /player#{project.roomId}")
        if project.roomId is None:
            room = next((room for room in project.rooms if room.id == assigned_room), None)
            if room is None:
                raise ValueError("The legacy player does not contain this room")
            clips = [clip for clip in project.clips if clip.roomId == assigned_room]
            used = {clip.templateId for clip in clips}
            project = project.model_copy(update={"rooms": [room], "clips": clips, "templates": [template for template in project.templates if len(project.rooms) == 1 or template.id in used or template.roomId == assigned_room]})
        prefix = f'playlist:{hashlib.sha256(assigned_room.encode()).hexdigest()[:16]}:'
        source_ids = {source.id: source.id if source.id.startswith(prefix) else prefix + hashlib.sha256(source.id.encode()).hexdigest()[:32] for source in project.sources}
        project = project.model_copy(update={
            'sources': [source.model_copy(update={'id': source_ids[source.id]}) for source in project.sources],
            'tracks': [track.model_copy(update={'playerNodeId': source_ids[track.playerNodeId]}) for track in project.tracks],
            'playerInstanceId': source_ids.get(project.playerInstanceId),
        })
        templates, renamed = {}, {}
        room_ids = {room.id for room in project.rooms}
        for template in project.templates:
            self.validate_template(template, offline_outputs)
            targets = {clip.roomId for clip in project.clips if clip.templateId == template.id}
            if template.roomId is not None:
                targets.add(template.roomId)
            if not targets:
                if len(room_ids) != 1:
                    raise ValueError(f'Choose a room for template {template.name}')
                targets = room_ids
            for room_id in sorted(targets):
                if room_id not in room_ids:
                    raise ValueError('A template references an unknown room')
                original = template.graph.model_dump()
                room = next(room for room in project.rooms if room.id == room_id)
                migrated = RoomBinding.for_room(room).migrate_hardware(original)
                graph = Graph.model_validate(RoomBinding(room_id).normalize(migrated))
                outputs = template.outputs
                if migrated is not original:
                    runtime = Runtime(self.workspace.catalog, preview=True)
                    try:
                        runtime.load(graph.model_dump(), offline_outputs=offline_outputs)
                        outputs = fixture_outputs(runtime)
                    finally:
                        runtime.close()
                asset = template.model_copy(update={'graph': graph, 'outputs': outputs, 'id': graph_digest(graph), 'roomId': room_id, 'metadata': (template.metadata or TemplateMetadata(name=template.name)).model_copy(update={'roomId': room_id})})
                renamed[(template.id, room_id)] = asset.id
                templates[asset.id] = asset
        return ShowProject.model_validate(project.model_copy(update={'roomId': assigned_room, 'templates': list(templates.values()),
            'clips': [clip.model_copy(update={'templateId': renamed[(clip.templateId, clip.roomId)]}) for clip in project.clips]}).model_dump())

    def configure_player(self, source, revision):
        self.check_revision(revision)
        if not all(value.strip() for value in (source.playlistUrl, source.browser, source.profile)):
            raise ValueError("Playlist URL, browser, and profile are required")
        if self.project.playerInstanceId not in (None, source.id):
            raise ValueError("Edit the current player instance instead of replacing its identity")
        project = self.project.model_dump()
        project["playerInstanceId"] = source.id
        project["sources"] = [source.model_dump()]
        self.replace(ShowProject.model_validate(project), revision, reset=True)
        self.pending_playlist = self.music.player(self.project.playerInstanceId)
        return self.snapshot()

    def replace(self, project, revision, record=True, reset=False):
        self.check_revision(revision)
        previous_sources = project.sources
        old_plan = self.offline_pipeline.plan
        plan = (PreparedOfflinePipeline.build(self.workspace.catalog.offline_library, project.offlineStages)
                if project.offlineStages != self.project.offlineStages else old_plan)
        project = self._bound_project(project, offline_outputs=plan.ports)
        if plan is old_plan and project.sources == self.project.sources:
            previous = {track.id: track for track in self.project.tracks}
            for track in project.tracks:
                before = previous.get(track.id)
                if (before is None or before.trackId != track.trackId or before.playerNodeId != track.playerNodeId
                        or before.sectionStartsMs == track.sectionStartsMs or track.sectionStartsMs is None):
                    continue
                timing = self.offline_pipeline.timing(before)
                if timing is not None and timing.sectionsReady and not set(track.sectionStartsMs).issubset(timing.barStartsMs):
                    raise ValueError('Section boundaries must be at detected bar starts')
        self.workspace.set_room_offline_outputs(self.room_id, plan.ports, player_id=self.player_id)
        try:
            if self.save_project is not None:
                self.save_project(project)
        except (OSError, ValueError):
            self.workspace.set_room_offline_outputs(self.room_id, old_plan.ports, player_id=self.player_id)
            raise
        for previous, source in zip(previous_sources, project.sources):
            if source.playlistId:
                continue
            existing = self.music.owned.get(previous.id) or self.workspace.players.get(previous.id)
            if existing is not None and (existing.playlist_url.value, existing.browser.value, existing.profile.value) == (source.playlistUrl, source.browser, source.profile):
                self.music.adopt(source, existing)
        self.room_catalog.update({room.id: room for room in project.rooms})
        position = self.current_position()
        previous_track, previous_local = self.locate(position)
        if reset:
            self.epoch += 1
            self.waiting_for_offline = False
            self.pause()
            self.audition_track = None
            position = 0
            self.current_music = None
        elif previous_track is not None and project.playlistRevision is not None:
            start = 0
            for occurrence in project.tracks:
                if occurrence.id == previous_track.id:
                    position = start + min(previous_local, occurrence.durationMs - 1)
                    break
                start += occurrence.durationMs
        if record:
            self.history = (self.history + [self.project])[-30:]
        self.offline_pipeline.reconcile(plan, self.project, project)
        self.project = project.model_copy(deep=True)
        self.validated = {template.id: template.outputs for template in project.templates}
        self.music.reconcile(self.project.sources, self.project.tracks)
        self.revision += 1
        self.position = min(position, self.duration)
        self.started_at = self.clock()
        self.error = ''
        self._reconcile_rooms()
        track, local = self.locate(self.position)
        if self.playing and (track is None or not (self.audition_track or self.offline_pipeline.ready(track)) or previous_track is None
                             or track.id != previous_track.id or local != previous_local):
            try:
                if track is None or self.audition_track and track.id != self.audition_track:
                    self.pause()
                else:
                    delay = self._play_audio(track, local, audition=self.audition_track is not None)
                    self.started_at = self.clock() + delay
            except (ValueError, RuntimeError) as error:
                self.pause()
                self.error = str(error)
        self.tick(discontinuity=reset)
        return self.snapshot()

    def undo(self, revision):
        self.check_revision(revision)
        if not self.history:
            raise ValueError('Nothing to undo')
        project = self.history[-1].model_copy(update={'rooms': self.project.rooms})
        result = self.replace(project, revision, record=False)
        self.history.pop()
        result['canUndo'] = bool(self.history)
        return result

    def prepare_template(self, body):
        name, graph = body.name, body.graph
        information = TemplateMetadata(name=name or "Template", roomId=body.roomId)
        if body.templateId is not None:
            saved = decode(self.templates.read(body.templateId))['payload']
            graph = saved['graph']
            metadata = saved.get('metadata')
            if metadata is None or metadata.get('roomId') != self.room_id:
                raise ValueError('This node template is not associated with the player room')
            name = metadata["name"]
            information = TemplateMetadata.model_validate(metadata)
        if body.graph is not None:
            RoomBinding(self.room_id).validate(body.graph.model_dump())
        runtime = Runtime(self.workspace.catalog, preview=True)
        try:
            graph = graph.model_dump() if body.graph is not None else graph
            room = next((room for room in self.project.rooms if room.id == body.roomId), None)
            if room is not None:
                graph = RoomBinding.for_room(room).migrate_hardware(graph)
            runtime.load(graph, offline_outputs=self.offline_pipeline.plan.ports)
            canonical = Graph.model_validate(runtime.graph)
            outputs = fixture_outputs(runtime)
            if not outputs:
                raise ValueError('The template has no fixture outputs to assign to a room')
            room_id = body.roomId
            if room_id != self.room_id:
                raise ValueError("A player can only import templates associated with its room")
            if not any(room.id == room_id for room in self.project.rooms):
                raise ValueError('Unknown room')
            canonical = Graph.model_validate(RoomBinding(room_id).normalize(canonical.model_dump()))
            asset = ShowTemplate(id=graph_digest(canonical), name=name or 'Template', graph=canonical, outputs=outputs, roomId=room_id, metadata=information)
        finally:
            runtime.close()
        return asset

    def import_template(self, body):
        self.check_revision(body.baseRevision)
        asset = self.prepare_template(body)
        if any(template.id == asset.id for template in self.project.templates):
            return self.snapshot()
        project = self.project.model_dump()
        project['templates'].append(asset.model_dump())
        return self.replace(ShowProject.model_validate(project), body.baseRevision)

    def import_playlist(self, player_id, revision, *, merge=False):
        self.check_revision(revision)
        if self.project.playerInstanceId not in (None, player_id):
            raise ValueError('Import music from the show player instance')
        player = self.music.player(player_id)
        previous = {track.trackId: track.durationMs for track in self.project.tracks if track.playerNodeId == player_id}
        skipped = 0
        with player._data_lock:
            if not player._entries:
                raise ValueError('Load the playlist before importing its music')
            tracks = []
            for index, entry in enumerate(player._entries):
                track_id = SequencerPlaylist.track_id(entry)
                duration = round(player.track_duration(index) * 1000) or previous.get(track_id, 0)
                if duration <= 0:
                    skipped += 1
                    continue
                metadata = player._entry_metadata(entry)
                tracks.append({'id': str(uuid4()), 'playerNodeId': player_id,
                    'trackId': track_id,
                    'title': metadata['title'], 'artist': metadata['artist'], 'durationMs': duration})
        if not tracks:
            raise ValueError('SoundCloud did not provide durations for any playable tracks')
        project = self.project.model_dump()
        project['playerInstanceId'] = player_id
        project['sources'] = [source for source in project['sources'] if source['id'] != player_id] + [source_definition(player).model_dump()]
        playlist_ids = {track['trackId'] for track in tracks}
        if merge:
            existing = {track.trackId for track in self.project.tracks if track.playerNodeId == player_id}
            tracks = [track for track in tracks if track['trackId'] not in existing]
        project['tracks'].extend(tracks)
        self.replace(ShowProject.model_validate(project), revision)
        if skipped:
            self.error = f'Skipped {skipped} tracks without a duration'
        if merge:
            self.offline_pipeline.start(
                [track for track in self.project.tracks if track.playerNodeId == player_id and track.trackId in playlist_ids],
                self.project.offlineStages,
            )
            return self.snapshot()
        return self.start_playlist_analysis()

    def start_playlist_analysis(self, *, append=False):
        if not self.project.tracks:
            raise ValueError('Load a playlist before preparing its music')
        managed = any(source.playlistId for source in self.project.sources)
        tracks = [track for track in self.project.tracks if not managed or track.audio_source]
        if append:
            self.offline_pipeline.enqueue(tracks, self.project.offlineStages)
        else:
            self.offline_pipeline.start(tracks, self.project.offlineStages)
        return self.snapshot()

    def audio(self, track):
        source = self.music.source(track)
        return source.audio, source.rate

    def _selected_monitor(self):
        binding = self.workspace.room_binding
        if binding is None or binding.id != self.room_id:
            self.monitor_selection = None
            return None
        if self.monitor_selection is not None:
            node, element = self.monitor_selection
            if self.workspace.nodes.get(node.name()) is node:
                return node, element
            self.monitor_selection = None
        return next(((node, 'chunk') for node in self.workspace.nodes.values()
                     if node.nodeName == 'StreamPlayer'), None)

    def _sync_monitor(self, source, position, track_id=None, *, audition=False):
        if self.offline_monitor is not None and self.offline_monitor[0] == track_id:
            self.output.monitor = self.offline_monitor[2]
            self.monitor_ready = True
            return
        selected = None if audition else self._selected_monitor()
        monitor = None
        if selected is not None and selected[0].nodeName == 'MusicStems':
            node, stem = selected
            monitor = node.audio_monitor(stem, self.music.silence if source is None else source, position)
        self.output.monitor = monitor
        self.monitor_ready = bool(selected is not None and
                                  (selected[0].nodeName == 'StreamPlayer' or monitor is not None and monitor.ready))

    def select_monitor(self, endpoint):
        binding = self.workspace.room_binding
        if endpoint is None or binding is None or binding.id != self.room_id:
            raise ValueError('Choose an audio monitor from the room’s active node template')
        node = self.workspace.nodes.get(endpoint.nodeId)
        if node is None or endpoint.element not in node.ui.get('monitorOutputs', {}):
            raise ValueError('Choose a Stream Player mix or Music Stems output')
        if node.nodeName == 'MusicStems':
            player = node.player()
            if player is None or player.sample_rate.value != MUSIC_STEM_RATE:
                raise ValueError('Connect Music Stems to a 44,100 Hz Stream Player before monitoring it')
        self.monitor_selection = (node, endpoint.element)
        self.offline_monitor = None
        track, position = self.locate(self.current_position())
        try:
            source = self.music.source(track)
        except ValueError:
            source = None
        self._sync_monitor(source, position / 1000, track.id if track else None)

    def _play_audio(self, track, local, *, audition=False):
        if not audition:
            self.offline_pipeline.require_ready(track)
        self.music.request(track, retry=True)
        source = self.music.source(track)
        self._sync_monitor(source, local / 1000, track.id, audition=audition)
        delay = 0.0
        if not self.workspace.preview:
            for player in self.workspace.players.values():
                if player._is_playing:
                    player.on_pause_requested(player._current_track_index)
            for node in self.workspace.nodes.values():
                if node.nodeName == 'StreamPlayer':
                    node.stop()
            self.output.volume = self.volume
            try:
                delay = self.output.play(source, local / 1000)
            except PortAudioError as error:
                self.pause()
                self.error = str(error)
                raise ValueError(f'Audio output unavailable: {error}') from None
        self.current_music = track.id
        return delay

    def pause(self):
        self.position = self.current_position()
        self.playing = False
        self.output.stop()

    def control(self, body):
        self.error = ''
        if body.action == 'monitor':
            self.select_monitor(body.monitor)
        elif body.action == 'volume':
            if body.volume is None:
                raise ValueError('Volume is required')
            self.volume = body.volume
            self.output.volume = body.volume
        elif body.action in {'pause', 'stop'}:
            self.waiting_for_offline = False
            self.pause()
            if body.action == 'stop':
                self.audition_track = None
                self.position = 0
                self.current_music = None
                self.epoch += 1
                self.tick(discontinuity=True)
        else:
            position = self.current_position()
            if body.action == 'seek' or body.action == 'audition' and body.positionMs is not None:
                if body.positionMs is None or body.positionMs > self.duration:
                    raise ValueError('Seek position must fit within the playlist')
                position = body.positionMs
                self.epoch += 1
            if body.action == 'play' and position >= self.duration:
                position = 0
            track, local = self.locate(position)
            audition = body.action == 'audition' or body.action == 'seek' and self.audition_track is not None
            resume = body.action in {'play', 'audition'} or self.playing
            delay = 0.0
            waiting = False
            if body.action == 'seek' and audition and (track is None or track.id != self.audition_track):
                self.output.stop()
                resume = audition = False
            if resume:
                if track is None:
                    raise ValueError('Add music to the show before playing')
                offline = self.offline_pipeline
                if body.action == 'seek' and not audition and not offline.ready(track):
                    self.output.stop()
                    resume = False
                    error = offline.plan.error or offline.errors.get(track.id)
                    waiting = not error
                    self.error = error or 'Waiting for offline analysis'
                else:
                    delay = self._play_audio(track, local, audition=audition)
            self.audition_track = track.id if audition else None
            self.waiting_for_offline = waiting
            self.position, self.started_at, self.playing = position, self.clock() + delay, resume
            self.tick(discontinuity=body.action in {'seek', 'audition'})
        return self.snapshot()

    def prepare_offline(self):
        self.offline_pipeline.tick(self.music, self.project.tracks, self.clock())

    def tick(self, discontinuity=False):
        self.music.tick()
        source = self.pending_playlist
        if source is not None:
            if self.music.owned.get(source.name()) is not source:
                self.pending_playlist = None
            elif not source.loading:
                self.pending_playlist = None
                try:
                    self.import_playlist(source.name(), self.revision, merge=True)
                except (ValueError, TypeError, KeyError) as error:
                    self.error = str(error)
        offline = self.offline_pipeline
        offline.poll()
        if self.playing and self.output.error:
            self.pause()
            self.error = self.output.error
        position = self.current_position()
        track, local = self.locate(position)
        if self.waiting_for_offline:
            if track is None or offline.plan.error or track.id in offline.errors:
                self.waiting_for_offline = False
                self.error = offline.plan.error or (offline.errors.get(track.id, '') if track else '')
            elif offline.ready(track):
                self.waiting_for_offline = False
                try:
                    self.started_at = self.clock() + self._play_audio(track, local)
                    self.playing = True
                    self.error = ''
                except (ValueError, RuntimeError) as error:
                    self.error = str(error)
        if self.playing and (track is None or self.audition_track is not None and track.id != self.audition_track):
            self.pause()
            self.current_music = None
        if self.playing and track is not None and self.current_music != track.id:
            if not offline.ready(track):
                self.pause()
                self.position = position - local
                self.waiting_for_offline = not (offline.plan.error or track.id in offline.errors)
                self.error = offline.plan.error or offline.errors.get(track.id) or 'Waiting for offline analysis'
            else:
                try:
                    delay = self._play_audio(track, local)
                    self.position, self.started_at = position, self.clock() + delay
                except (ValueError, RuntimeError) as error:
                    self.pause()
                    self.error = str(error)
        audition = self.audition_track is not None
        track_ready = not audition and track is not None and offline.ready(track)
        offline_results = offline.outputs(track if track_ready else None)
        try:
            source = self.music.source(track) if track_ready else self.music.silence
        except ValueError:
            source = self.music.silence
        self._sync_monitor(source, local / 1000, track.id if track else None, audition=audition)
        if self.workspace.uses_player(self.room_id, self.player_id):
            hop = analysis_hop(self.workspace)
            block = (track.id if track_ready else None, int(local / hop))
            new_graph = self.workspace_graph is not self.workspace.graph
            if discontinuity or new_graph or block != self.workspace_block:
                changed_track = self.workspace_block is None or block[0] != self.workspace_block[0]
                reset = discontinuity or new_graph or changed_track or block[1] < self.workspace_block[1]
                if manages_analysis(self.workspace, hop):
                    previous = self.workspace_block[1] if self.workspace_block else None
                    progress = advance_room_analysis(self.workspace, source, local / 1000, previous, block[1], reset, hop,
                                                     offline_results)
                    if progress is None:
                        errors = poll_analysis(self.workspace)
                        if errors:
                            self.error = errors[0]['message']
                        if reset:
                            self.workspace_block = self.workspace_graph = None
                    else:
                        self.workspace_block = (block[0], progress.frame)
                        self.workspace_graph = self.workspace.graph
                        if progress.errors:
                            self.error = progress.errors[0]['message']
                else:
                    feed_room_audio(self.workspace, source, local / 1000, reset, offline_results)
                    self.workspace_block = block
                    self.workspace_graph = self.workspace.graph
            else:
                errors = poll_analysis(self.workspace)
                if errors:
                    self.error = errors[0]['message']
        else:
            self.workspace_block = self.workspace_graph = None
        assets = {template.id: template for template in self.project.templates}
        changed = False
        for room in self.project.rooms:
            clip = next((clip for clip in self.project.clips if clip.roomId == room.id and track_ready
                and clip.occurrenceId == track.id and clip.startMs <= local < clip.endMs), None)
            playback = self.rooms[room.id]
            previous_signature = playback.signature
            if clip and room.id in self.prefetched and self.prefetched[room.id].clip_id == clip.id:
                playback.close()
                playback = self.rooms[room.id] = self.prefetched.pop(room.id)
            playback.activate(clip, assets[clip.templateId] if clip else None, discontinuity,
                              offline_outputs=offline.plan.ports, room=room)
            changed = changed or previous_signature != playback.signature
            playback.tick(source, local / 1000, track.id if track_ready else None, offline_results)
        if changed:
            self.epoch += 1
        if self.playing and not audition:
            self._prefetch(position, assets)
            if offline.plan.ports is None and not offline.queued:
                offset = 0
                for upcoming in self.project.tracks:
                    if position < offset <= position + 5000:
                        self.music.request(upcoming)
                    offset += upcoming.durationMs

    def _prefetch(self, position, assets):
        offsets, start = {}, 0
        for track in self.project.tracks:
            offsets[track.id] = start
            start += track.durationMs
        for room in self.project.rooms:
            future = sorted((clip for clip in self.project.clips if clip.roomId == room.id
                and position < offsets[clip.occurrenceId] + clip.startMs <= position + 5000),
                key=lambda clip: offsets[clip.occurrenceId] + clip.startMs)
            next_clip = future[0] if future else None
            prepared = self.prefetched.get(room.id)
            if prepared and (next_clip is None or prepared.clip_id != next_clip.id):
                self.prefetched.pop(room.id).close()
                prepared = None
            if next_clip and prepared is None:
                prepared = RoomPlayback(self.workspace.catalog)
                prepared.activate(next_clip, assets[next_clip.templateId], offline_outputs=self.offline_pipeline.plan.ports, room=room)
                self.prefetched[room.id] = prepared

    def transport(self):
        position = self.current_position()
        track, _ = self.locate(position)
        selected = self._selected_monitor() if self.audition_track is None else None
        monitor = None if selected is None else {
            'nodeId': selected[0].name(), 'element': selected[1],
            'ready': selected[0].nodeName == 'StreamPlayer' or self.monitor_ready,
        }
        if track is not None and self.offline_monitor is not None and self.offline_monitor[0] == track.id:
            endpoint = self.offline_monitor[1]
            monitor = None if endpoint is None else {**endpoint.model_dump(), 'ready': True, 'offline': True}
        return {'epoch': self.epoch, 'playing': self.playing, 'positionMs': position, 'durationMs': self.duration,
            'occurrenceId': track.id if track else None, 'sampledAtMs': self.clock() * 1000,
            'volume': self.volume, 'error': self.error, 'monitor': monitor,
            'readyTrackIds': [track.id for track in self.project.tracks if self.music.ready(track)],
            'offlineTracks': self.offline_pipeline.statuses(self.project.tracks),
            'offlineError': self.offline_pipeline.plan.error,
            'playlistLoading': self.pending_playlist is not None,
            'playlistAnalysis': self.offline_pipeline.job.model_dump() if self.offline_pipeline.job is not None else None}

    def snapshot(self):
        return {'roomId': self.room_id, 'playerId': self.player_id, 'revision': self.revision, 'project': self.project.model_dump(), 'transport': self.transport(),
            'rooms': [self.rooms[room.id].status(room.id) for room in self.project.rooms], 'canUndo': bool(self.history)}

    def frame(self, room_ids):
        return {'roomId': self.room_id, 'playerId': self.player_id, 'revision': self.revision, 'transport': self.transport(),
            'rooms': [self.rooms[room.id].frame(room) for room in self.project.rooms if room.id in room_ids]}

    def close(self):
        self.offline_pipeline.reset()
        self.output.stop()
        self.output.close()
        self.music.close()
        for room in list(self.rooms.values()) + list(self.prefetched.values()):
            room.close()
