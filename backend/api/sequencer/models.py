from typing import Annotated, Any, Literal
from pydantic import ConfigDict, Field, model_validator
from ..schemas import Model, Graph, Finite

class ShowModel(Model):
    model_config = ConfigDict(extra='forbid', json_schema_serialization_defaults_required=True)

Id = Annotated[str, Field(min_length=1, max_length=200)]
Point = Annotated[list[Finite], Field(min_length=3, max_length=3)]

class ShowSource(ShowModel):
    id: Id
    playlistUrl: str
    browser: str = 'chrome'
    profile: str = 'Default'
    prefetchSeconds: Annotated[Finite, Field(ge=0, le=300)] = 10
    cache: bool = True

    def settings_key(self):
        return (self.id, self.playlistUrl, self.browser, self.profile)


class ShowPlayerEdit(ShowModel):
    baseRevision: int
    source: ShowSource


class ShowTrack(ShowModel):
    id: Id
    playerNodeId: Id
    trackId: Id
    title: str
    artist: str = ''
    durationMs: Annotated[int, Field(gt=0)]

class ShowFixture(ShowModel):
    id: Id
    name: str
    numberPoints: Annotated[int, Field(ge=1, le=4096)]
    position: Point = [0, 1.6, -5]
    angle: Finite = 0

class ShowRoom(ShowModel):
    author: str | None = None
    genre: str | None = None
    id: Id
    name: Annotated[str, Field(min_length=1)]
    fixtures: list[ShowFixture] = []

class ShowTemplate(ShowModel):
    roomId: str | None = None

    @model_validator(mode="before")
    @classmethod
    def remove_player_binding(cls, value):
        if type(value) is dict:
            value = {key: item for key, item in value.items() if key != "playerInstanceId"}
        return value
    id: Id
    name: str
    graph: Graph
    outputs: dict[str, int]

class TemplateClip(ShowModel):
    id: Id
    roomId: Id
    occurrenceId: Id
    templateId: Id
    startMs: Annotated[int, Field(ge=0)]
    endMs: Annotated[int, Field(gt=0)]
    bindings: dict[str, str] = {}

class ShowProject(ShowModel):
    roomId: str | None = None
    author: str | None = None
    playerInstanceId: str | None = None
    version: Literal[1] = 1
    name: Annotated[str, Field(min_length=1)] = 'Untitled show'
    sources: list[ShowSource] = []
    tracks: list[ShowTrack] = []
    rooms: list[ShowRoom] = [ShowRoom(id='default', name='Default room')]
    templates: list[ShowTemplate] = []
    clips: list[TemplateClip] = []

    @model_validator(mode='after')
    def validate_schedule(self):
        for items in (self.sources, self.tracks, self.rooms, self.templates, self.clips):
            if len({item.id for item in items}) != len(items):
                raise ValueError('IDs must be unique')
        source_ids = {source.id for source in self.sources}
        if self.sources and any(track.playerNodeId not in source_ids for track in self.tracks):
            raise ValueError('Music references an unknown source')
        if self.playerInstanceId is not None:
            if self.playerInstanceId not in source_ids:
                raise ValueError("Choose an existing player instance")
            if any(track.playerNodeId != self.playerInstanceId for track in self.tracks):
                raise ValueError("All music must use the show player instance")
        if self.roomId is not None:
            if len(self.rooms) != 1 or self.rooms[0].id != self.roomId:
                raise ValueError("A player must contain exactly its assigned room")
            if any(template.roomId != self.roomId for template in self.templates):
                raise ValueError("A player can only import templates associated with its room")
        tracks = {track.id: track for track in self.tracks}
        rooms = {room.id: room for room in self.rooms}
        templates = {template.id: template for template in self.templates}
        for room in self.rooms:
            if len({fixture.id for fixture in room.fixtures}) != len(room.fixtures):
                raise ValueError('Fixture IDs must be unique within a room')
        lanes = {}
        for clip in self.clips:
            if clip.roomId not in rooms or clip.occurrenceId not in tracks or clip.templateId not in templates:
                raise ValueError('Clip references an unknown room, music occurrence, or template')
            if not clip.startMs < clip.endMs <= tracks[clip.occurrenceId].durationMs:
                raise ValueError('Clip must fit within its music occurrence')
            if templates[clip.templateId].roomId not in (None, clip.roomId):
                raise ValueError("Remap the template fixtures before assigning it to another room")
            outputs = templates[clip.templateId].outputs
            fixtures = {fixture.id: fixture for fixture in rooms[clip.roomId].fixtures}
            if set(clip.bindings) != set(outputs) or len(set(clip.bindings.values())) != len(clip.bindings):
                raise ValueError('Bind each LED output to a distinct room fixture')
            for output, fixture_id in clip.bindings.items():
                if fixture_id not in fixtures or fixtures[fixture_id].numberPoints != outputs[output]:
                    raise ValueError('LED output and room fixture point counts must match')
            lanes.setdefault((clip.roomId, clip.occurrenceId), []).append(clip)
        for clips in lanes.values():
            ordered = sorted(clips, key=lambda clip: (clip.startMs, clip.id))
            if any(left.endMs > right.startMs for left, right in zip(ordered, ordered[1:])):
                raise ValueError('Template clips cannot overlap in the same room and music')
        return self

class ShowTransport(ShowModel):
    epoch: int
    playing: bool
    positionMs: Finite
    durationMs: int
    occurrenceId: str | None
    sampledAtMs: Finite
    volume: Annotated[Finite, Field(ge=0, le=1)]
    error: str
    readyTrackIds: list[str]

class ShowRoomStatus(ShowModel):
    roomId: str
    activeClipId: str | None
    error: str

class ShowSnapshot(ShowModel):
    roomId: str
    revision: int
    project: ShowProject
    transport: ShowTransport
    rooms: list[ShowRoomStatus]
    canUndo: bool

class ShowOutput(ShowModel):
    fixtureId: str
    data: Any
    brushes: Any

class ShowRoomFrame(ShowRoomStatus):
    values: list[ShowOutput]

class ShowFrame(ShowModel):
    roomId: str
    revision: int
    transport: ShowTransport
    rooms: list[ShowRoomFrame]

class ShowProjectEdit(ShowModel):
    baseRevision: int
    project: ShowProject
    resetTransport: bool = False

class PreparedTemplate(ShowModel):
    template: ShowTemplate
    sourceRoomId: str | None


class ShowTemplateImport(ShowModel):
    roomId: str | None = None
    baseRevision: int
    templateId: str | None = None
    name: str = ''
    graph: Graph | None = None

    @model_validator(mode='after')
    def one_source(self):
        if (self.templateId is None) == (self.graph is None):
            raise ValueError('Choose a library template or supply a graph')
        return self

class ShowPlaylistImport(ShowModel):
    baseRevision: int
    playerNodeId: str

class ShowControl(ShowModel):
    action: Literal['play', 'pause', 'stop', 'seek', 'volume']
    positionMs: Annotated[Finite, Field(ge=0)] | None = None
    volume: Annotated[Finite, Field(ge=0, le=1)] | None = None

class ShowWatch(ShowModel):
    roomId: str = "default"
    enabled: bool
    roomIds: list[str] = []

class ShowUndo(ShowModel):
    baseRevision: int
