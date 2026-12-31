from typing import Annotated, Any, ClassVar, Literal
from pydantic import ConfigDict, Field, field_validator, model_validator

from backend.dmx.patch import HardwarePatch
from backend.fixtures.profile import FixtureMode
from backend.nodes.online.visual.fixture_node import FixtureNode
from backend.nodes.online.visual.moving_head_beam_node import MovingHeadBeamNode
from backend.nodes.online.visual.fixture_group_node import GROUP_MEMBER_LIMIT
from backend.components.elements.parameters import validate_shape
from backend.nodes.online.visual.prism_laser_node import PrismLaserNode
from backend.nodes.online.visual.sol_i_blinder_node import SolIBlinderNode
from backend.nodes.online.visual.festival_fixture_nodes import (
    MovingHeadSpotNode, MovingHeadWashNode, LaserProjectorNode, StrobeFixtureNode, HazerNode, LedVideoPanelNode,
)
from ..schemas import Model, Graph, Finite, TemplateMetadata, Endpoint

class ShowModel(Model):
    model_config = ConfigDict(extra='forbid', json_schema_serialization_defaults_required=True)

Id = Annotated[str, Field(min_length=1, max_length=200)]
Point = Annotated[list[Finite], Field(min_length=3, max_length=3)]
Size = Annotated[list[Annotated[Finite, Field(gt=0, le=60)]], Field(min_length=3, max_length=3)]

class ShowSource(ShowModel):
    id: Id
    playlistUrl: str = ''
    playlistId: Id | None = None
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
    sectionStartsMs: list[int] | None = None
    genres: list[str] = Field(default_factory=list)
    audioObjectKey: str | None = None
    soundcloudUrl: str | None = None

    @property
    def audio_source(self):
        return self.audioObjectKey or self.soundcloudUrl

    @model_validator(mode='after')
    def validate_section_starts(self):
        starts = self.sectionStartsMs
        if starts is not None and (starts != sorted(set(starts)) or
                                   any(start <= 0 or start >= self.durationMs for start in starts)):
            raise ValueError('Section starts must be ordered within the track')
        return self

LedCount = Annotated[int, Field(ge=1, le=4096)]


class LedsBandOutput(ShowModel):
    kind: Literal['leds_band'] = 'leds_band'
    numberPoints: LedCount


class MovingHeadOutput(ShowModel):
    kind: Literal['moving_head_beam', 'moving_head_spot', 'moving_head_wash', 'laser_projector', 'lightwave_prism_60w'] = 'moving_head_beam'


class DeviceOutput(ShowModel):
    kind: Literal['strobe', 'hazer', 'elation_sol_i_blinder']


PanelResolution = Annotated[int, Field(ge=1, le=128)]


class PanelOutput(ShowModel):
    kind: Literal['led_video_panel'] = 'led_video_panel'
    rows: PanelResolution
    columns: PanelResolution


class ProfileFixtureOutput(ShowModel):
    kind: Literal['gdtf'] = 'gdtf'
    shapes: dict[str, tuple[int, ...]]


FixtureOutput = Annotated[
    LedsBandOutput | MovingHeadOutput | DeviceOutput | PanelOutput | ProfileFixtureOutput,
    Field(discriminator='kind'),
]

OPTICAL_NODES = {node.fixture_kind: node for node in
                 (MovingHeadBeamNode, MovingHeadSpotNode, MovingHeadWashNode, LaserProjectorNode, PrismLaserNode)}
DEVICE_NODES = {node.fixture_kind: node for node in (StrobeFixtureNode, HazerNode, SolIBlinderNode)}


class RoomFixture(ShowModel):
    id: Id
    name: str
    position: Point = [0, 1.6, -5]


class LedsBandFixture(RoomFixture):
    kind: Literal['leds_band'] = 'leds_band'
    node_type: ClassVar[str] = 'LedsNode'
    numberPoints: LedCount
    angle: Finite = 0
    length: Annotated[Finite, Field(gt=0, le=30)] = 10
    roll: Finite = 0

    def node_parameters(self):
        return {'number_points': self.numberPoints}

    def signal_shapes(self):
        return {'data': (self.numberPoints,), 'brushes': (self.numberPoints, 4)}

    def output(self):
        return LedsBandOutput(numberPoints=self.numberPoints)


class MovingHeadFixture(RoomFixture):
    kind: Literal['moving_head_beam', 'moving_head_spot', 'moving_head_wash', 'laser_projector', 'lightwave_prism_60w']
    rotation: Point = [0, 0, 0]
    beamWidth: Annotated[Finite, Field(ge=0.25, le=75)] = 5
    intensity: Annotated[Finite, Field(ge=0, le=10)] = 1

    @property
    def node_type(self):
        return OPTICAL_NODES[self.kind].nodeName

    def node_parameters(self):
        return {'positions': [[axis] for axis in self.position]}

    def signal_shapes(self):
        return OPTICAL_NODES[self.kind].input_shapes

    def output(self):
        return MovingHeadOutput(kind=self.kind)


class DeviceFixture(RoomFixture):
    kind: Literal['strobe', 'hazer', 'elation_sol_i_blinder']
    rotation: Point = [0, 0, 0]
    intensity: Annotated[Finite, Field(ge=0, le=10)] = 1

    @property
    def node_type(self):
        return DEVICE_NODES[self.kind].nodeName

    def node_parameters(self):
        return {}

    def signal_shapes(self):
        return DEVICE_NODES[self.kind].input_shapes

    def output(self):
        return DeviceOutput(kind=self.kind)


class VideoPanelFixture(RoomFixture):
    kind: Literal['led_video_panel']
    node_type: ClassVar[str] = LedVideoPanelNode.nodeName
    rotation: Point = [0, 0, 0]
    size: Size = [2, 1, 0.08]
    rows: PanelResolution = 16
    columns: PanelResolution = 16

    def node_parameters(self):
        return {'rows': self.rows, 'columns': self.columns}

    def signal_shapes(self):
        return {'pixels': (self.rows, self.columns, 3)}

    def output(self):
        return PanelOutput(rows=self.rows, columns=self.columns)


class ProfileFixture(RoomFixture):
    kind: Literal['gdtf'] = 'gdtf'
    node_type: ClassVar[str] = FixtureNode.nodeName
    manufacturer: str
    model: str
    profileRevision: Annotated[str, Field(pattern=r'^[a-f0-9]{64}$')]
    mode: FixtureMode
    rotation: Point = [0, 0, 0]

    def node_parameters(self):
        return {
            'controls': [control.model_dump() for control in self.mode.controls],
            'positions': [[axis] for axis in self.position],
        }

    def signal_shapes(self):
        return {control.id: (len(control.default),) for control in self.mode.controls}

    def control_layout(self):
        return {control.id: (control.unit, len(control.default)) for control in self.mode.controls}

    def output(self):
        return ProfileFixtureOutput(shapes=self.signal_shapes())


ShowFixture = LedsBandFixture | MovingHeadFixture | DeviceFixture | VideoPanelFixture | ProfileFixture


class ScenicElement(RoomFixture):
    kind: Literal['tent', 'stage_deck', 'dj_booth', 'truss', 'pa_tower',
                  'round_stage', 'lighting_spire', 'rotating_booth']
    size: Size
    rotation: Point = [0, 0, 0]
    rotationSpeed: Annotated[Finite, Field(ge=-60, le=60)] = 0


class FixtureGroup(ShowModel):
    id: Id
    name: Annotated[str, Field(min_length=1)]
    fixtureIds: Annotated[list[Id], Field(min_length=2, max_length=GROUP_MEMBER_LIMIT)]
    previewLighting: bool | None = None


class AuditoriumLayout(ShowModel):
    width: Annotated[Finite, Field(gt=0, le=120)]
    depth: Annotated[Finite, Field(gt=0, le=120)]
    height: Annotated[Finite, Field(gt=0, le=60)]
    balconyHeights: Annotated[list[Annotated[Finite, Field(gt=0)]], Field(max_length=2)] = Field(default_factory=list)

    @model_validator(mode='after')
    def validate_balcony_heights(self):
        if self.balconyHeights != sorted(set(self.balconyHeights)) or any(
            level >= self.height for level in self.balconyHeights
        ):
            raise ValueError('Balcony heights must increase and stay below the ceiling')
        return self


class ShowRoom(ShowModel):
    author: str | None = None
    genre: str | None = None
    id: Id
    name: Annotated[str, Field(min_length=1)]
    fixtures: list[ShowFixture] = []
    environment: Literal['indoor', 'outdoor'] = 'indoor'
    auditorium: AuditoriumLayout | None = None
    fixtureGroups: list[FixtureGroup] = []
    hardwarePatch: HardwarePatch | None = None
    scenery: list[ScenicElement] = []
    previewLighting: bool = False

    @model_validator(mode='after')
    def validate_fixtures(self):
        elements = [*self.fixtures, *self.scenery, *self.fixtureGroups]
        ids = {element.id for element in elements}
        if len(ids) != len(elements) or f'room-audio:{self.id}' in ids:
            raise ValueError('Room elements require unique IDs distinct from the audio source')
        fixtures = {fixture.id: fixture for fixture in self.fixtures}
        assigned = set()
        for group in self.fixtureGroups:
            ids = set(group.fixtureIds)
            if not ids <= fixtures.keys():
                raise ValueError(f'{group.name} contains an unknown fixture')
            if len(ids) != len(group.fixtureIds) or ids & assigned:
                raise ValueError('A fixture can only belong to one group')
            first = fixtures[group.fixtureIds[0]]
            shapes = first.signal_shapes()
            members = [fixtures[member] for member in ids]
            if any(fixture.kind != first.kind or fixture.signal_shapes() != shapes for fixture in members):
                raise ValueError(f'{group.name} requires compatible fixture controls')
            if first.kind == 'gdtf' and any(fixture.control_layout() != first.control_layout() for fixture in members):
                raise ValueError(f'{group.name} requires matching fixture control units')
            for shape in shapes.values():
                validate_shape((*shape, len(ids)))
            assigned.update(ids)
        return self

class ShowTemplate(ShowModel):
    metadata: TemplateMetadata | None = None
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
    outputs: dict[str, FixtureOutput]

    @field_validator('outputs', mode='before')
    @classmethod
    def migrate_led_outputs(cls, outputs):
        if type(outputs) is dict:
            return {key: {'kind': 'leds_band', 'numberPoints': value} if type(value) is int else value
                    for key, value in outputs.items()}
        return outputs

class TemplateClip(ShowModel):
    id: Id
    roomId: Id
    occurrenceId: Id
    templateId: Id
    startMs: Annotated[int, Field(ge=0)]
    endMs: Annotated[int, Field(gt=0)]
    bindings: dict[str, str] = {}

class OfflineStageOutput(ShowModel):
    stageId: Id
    resultName: Id


class PlayerOfflineStage(ShowModel):
    id: Id
    templateId: Id
    inputs: dict[str, OfflineStageOutput] = Field(default_factory=dict)


class PlaylistArrangement(ShowModel):
    clips: list[TemplateClip] = Field(default_factory=list)
    sectionStarts: dict[str, list[int]] = Field(default_factory=dict)


class ShowProject(ShowModel):
    roomId: str | None = None
    author: str | None = None
    playerInstanceId: str | None = None
    playlistRevision: int | None = None
    playlistName: str | None = None
    playlistArrangements: dict[str, PlaylistArrangement] = Field(default_factory=dict)
    version: Literal[1] = 1
    name: Annotated[str, Field(min_length=1)] = 'Untitled show'
    sources: list[ShowSource] = []
    tracks: list[ShowTrack] = []
    rooms: list[ShowRoom] = [ShowRoom(id='default', name='Default room')]
    templates: list[ShowTemplate] = []
    clips: list[TemplateClip] = []
    offlineStages: list[PlayerOfflineStage] = Field(default_factory=list)

    @model_validator(mode='after')
    def validate_schedule(self):
        earlier = set()
        stage_templates = set()
        for stage in self.offlineStages:
            if stage.id in earlier or stage.templateId in stage_templates:
                raise ValueError('Each offline template can appear once')
            if any(binding.stageId not in earlier for binding in stage.inputs.values()):
                raise ValueError('Offline inputs must come from earlier stages')
            earlier.add(stage.id)
            stage_templates.add(stage.templateId)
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
                raise ValueError('Bind each output to a distinct room fixture')
            for output, fixture_id in clip.bindings.items():
                spec = outputs[output]
                if fixture_id not in fixtures or fixtures[fixture_id].output() != spec:
                    raise ValueError('Fixture kind and signal dimensions must match the template output')
                if spec.kind != 'leds_band' and fixture_id != output:
                    raise ValueError('Bind the output to its room fixture ID')
            lanes.setdefault((clip.roomId, clip.occurrenceId), []).append(clip)
        for clips in lanes.values():
            ordered = sorted(clips, key=lambda clip: (clip.startMs, clip.id))
            if any(left.endMs > right.startMs for left, right in zip(ordered, ordered[1:])):
                raise ValueError('Template clips cannot overlap in the same room and music')
        return self

class ShowMonitor(Endpoint):
    ready: bool
    offline: bool = False


class OfflineTrackStatus(ShowModel):
    state: Literal['pending', 'ready', 'error']
    error: str = ''
    timingRevision: int = 0


class AnalysisTrackProgress(ShowModel):
    step: int = 0
    state: Literal['queued', 'running', 'ready', 'error'] = 'queued'
    percent: int | None = None
    error: str = ''


class PlaylistAnalysisProgress(ShowModel):
    id: str
    revision: int = 0
    stages: list[str]
    tracks: dict[str, AnalysisTrackProgress]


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
    offlineTracks: dict[str, OfflineTrackStatus] = Field(default_factory=dict)
    offlineError: str = ''
    playlistLoading: bool = False
    playlistAnalysis: PlaylistAnalysisProgress | None = None
    monitor: ShowMonitor | None = None

class ShowRoomStatus(ShowModel):
    roomId: str
    activeClipId: str | None
    error: str

class PlayerContextChoice(ShowModel):
    name: str
    roomId: str
    playerId: str | None = None


class ShowSnapshot(ShowModel):
    roomId: str
    playerId: str | None = None
    revision: int
    project: ShowProject
    transport: ShowTransport
    rooms: list[ShowRoomStatus]
    canUndo: bool

class ShowOutput(ShowModel):
    fixtureId: str
    signals: dict[str, Any]

class ShowRoomFrame(ShowRoomStatus):
    values: list[ShowOutput]

class ShowFrame(ShowModel):
    roomId: str
    playerId: str | None = None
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
    action: Literal['play', 'pause', 'stop', 'seek', 'volume', 'monitor', 'audition']
    monitor: Endpoint | None = None
    positionMs: Annotated[Finite, Field(ge=0)] | None = None
    volume: Annotated[Finite, Field(ge=0, le=1)] | None = None

class ShowWatch(ShowModel):
    roomId: str = "default"
    playerId: str | None = None
    enabled: bool
    roomIds: list[str] = []

class ShowUndo(ShowModel):
    baseRevision: int
