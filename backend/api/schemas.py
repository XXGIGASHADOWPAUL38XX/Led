"""Wire contract: every command payload and server event, shared with the generated TypeScript types.

Field names are the wire names (camelCase), so the Python models, the MessagePack payloads and the
TypeScript types spell them identically. Values that carry packed NumPy arrays stay `Any`.
"""
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, TypeAdapter, model_validator

Finite = Annotated[float, Field(allow_inf_nan=False)]
Position = Annotated[list[Finite], Field(min_length=2, max_length=2)]


class Model(BaseModel):
    """Fields typed `T = None` are omitted when they do not apply and never sent as null; `T | None` may be null."""
    model_config = ConfigDict(extra="forbid")


# --- Graph -----------------------------------------------------------------------------------------

class Endpoint(Model):
    nodeId: str
    element: str


class ReductionTransform(Model):
    kind: Literal['average', 'median', 'min', 'max', 'first', 'sum', 'product', 'divide', 'standard_deviation', 'nonzero_count']
    axes: list[int] | None = None


class RemapTransform(Model):
    kind: Literal['remap']
    id: Annotated[str, StringConstraints(pattern=r'^[A-Za-z0-9_-]{1,64}$')] = Field(default=None, exclude_if=lambda value: value is None)
    inputRange: Annotated[list[Finite], Field(min_length=2, max_length=2)]
    outputRange: Annotated[list[Finite], Field(min_length=2, max_length=2)]


class SliceTransform(Model):
    kind: Literal['slice']
    axis: int
    start: int | None = None
    end: int | None = None


class SelectTransform(Model):
    kind: Literal['select']
    axis: int
    index: int


class ClipTransform(Model):
    kind: Literal['clip']
    min: Finite
    max: Finite


class ThresholdTransform(Model):
    kind: Literal['threshold']
    cutoff: Finite


class PeakFilterTransform(Model):
    kind: Literal['peak_filter']
    axis: int = -1
    peaks: Annotated[int, Field(ge=1, le=4096)] | None = None
    neighbors: int = Field(default=1, ge=1)


class PowerTransform(Model):
    kind: Literal['power']
    exponent: Finite


class DifferenceTransform(Model):
    kind: Literal['difference']
    abs: bool = True


class SpectrumTransform(Model):
    kind: Literal['log1p', 'unit_sum', 'abs', 'round']


class NormalizeTransform(Model):
    kind: Literal['normalize']
    axis: int = -1


class ReshapeTransform(Model):
    kind: Literal['reshape']
    shape: list[int]


class TransposeTransform(Model):
    kind: Literal['transpose']
    axes: list[int] | None = None


class ReverseTransform(Model):
    kind: Literal['reverse']
    axis: int


class SortTransform(Model):
    kind: Literal['sort']
    axis: int = -1


class IndexTransform(Model):
    kind: Literal['argmin', 'argsort', 'argmax']
    axis: int = -1


class InterpolatePeakTransform(Model):
    kind: Literal['interpolate_peak']
    axis: int = -1


class WindowTransform(Model):
    kind: Literal['window']
    start: int = 0
    end: int = 0
    mode: Literal['difference'] | None = Field(default=None, exclude_if=lambda value: value is None)
    initial: Finite = 0
    axis: int | None = Field(default=None, exclude_if=lambda value: value is None)
    frameSource: Endpoint = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode='before')
    @classmethod
    def migrate_history(cls, value):
        if type(value) is dict and 'frames' in value:
            result = dict(value)
            frames = TypeAdapter(Annotated[int, Field(ge=1, le=1000)]).validate_python(result.pop('frames'))
            delay = TypeAdapter(Annotated[int, Field(ge=0, le=1000)]).validate_python(result.pop('offset', 0))
            result.update(start=1 - frames - delay, end=-delay)
            return result
        return value

    @model_validator(mode='after')
    def validate_range(self):
        if self.mode == 'difference':
            if not (-10000 <= self.start <= 0 <= self.end <= 10000):
                raise ValueError('Window difference needs a range containing frame 0 within ±10,000 frames')
        elif not (-1999 <= self.start <= self.end <= 1000 and self.end >= -1000
                  and self.end - self.start < 1000):
            raise ValueError('A Window needs an ordered range containing 1 to 1000 frames')
        return self


TransformSteps = Annotated[list[Annotated[
    ReductionTransform | RemapTransform | SliceTransform | ReshapeTransform | TransposeTransform |
    ReverseTransform | WindowTransform | SelectTransform | ClipTransform | ThresholdTransform | PowerTransform | SpectrumTransform |
    NormalizeTransform | PeakFilterTransform | DifferenceTransform | SortTransform | IndexTransform | InterpolatePeakTransform,
    Field(discriminator='kind')]], Field(max_length=16)]
OutputTransforms = dict[str, TransformSteps]


class TransformGroup(Model):
    id: str = Field(pattern=r'^transform:[a-z0-9_-]+$', max_length=80)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    source: str = Field(min_length=1)
    steps: TransformSteps


TransformGroups = Annotated[list[TransformGroup], Field(max_length=32)]


class IndexedTimingBinding(Model):
    axis: int
    starts: Endpoint
    frameMs: Endpoint


class GraphNode(Model):
    # The runtime fills position and parameters on every node it holds, so responses always carry them.
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    id: str
    type: str
    position: Position = [0, 0]
    parameters: dict[str, Any] = {}
    subgraph: "SubgraphDefinition" = Field(default=None, exclude_if=lambda value: value is None)
    transforms: OutputTransforms = Field(default=None, exclude_if=lambda value: not value)
    transformGroups: TransformGroups = Field(default=None, exclude_if=lambda value: not value)
    playbackTiming: dict[str, IndexedTimingBinding] = Field(default=None, exclude_if=lambda value: not value)


class Connection(Model):
    id: str
    source: Endpoint
    target: Endpoint


class Graph(Model):
    nodes: list[GraphNode]
    connections: list[Connection]


class SubgraphDefinition(Model):
    graph: Graph
    input: Endpoint | None = None
    output: Endpoint | None = None


GraphNode.model_rebuild()


class TemplateMetadata(Model):
    """Template information shared by the library, saved files, and editor."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    name: str = Field(min_length=1)
    genre: str | None = None
    author: str | None = None
    roomId: str | None = None
    description: str | None = None

    @model_validator(mode="before")
    @classmethod
    def legacy_author(cls, value):
        if type(value) is dict and "creator" in value:
            value = dict(value)
            value.setdefault("author", value.pop("creator"))
        return value


class NodeAsset(Model):
    version: Literal[1] = 1
    graph: Graph
    metadata: TemplateMetadata
    ui: dict[str, Any] = {}
    rooms: dict[str, Any] = {}


class TemplateEntry(Model):
    id: str
    metadata: TemplateMetadata


class LegacyTemplate(BaseModel):
    """Jev's saved constructor values: nodes with `state` and `connects` tuples."""
    nodes: list[dict[str, Any]]
    connects: list[Annotated[list[str], Field(min_length=4, max_length=4)]]


# --- Descriptors -----------------------------------------------------------------------------------

class Option(Model):
    value: Any
    label: str


class ElementDescriptor(Model):
    name: str
    label: str
    kind: str
    value: Any
    disabled: bool
    min: float | None = None
    max: float | None = None
    integer: bool = None
    optional: bool = None
    options: list[Option] = None
    shape: list[int] = None
    dtype: str = None
    defaultType: str = None
    selectionElements: list[str] = None
    itemPorts: list[str | None] = None
    shapeMode: Literal["auto", "default", "manual"] = None


class OfflineOutputGroup(Model):
    id: str
    name: str


class PortDescriptor(Model):
    name: str
    displayName: str = None
    direction: Literal["in", "out"]
    shape: list[int]
    accepts: list[int] = None
    acceptsShapes: list[list[int]] = None
    acceptsEmpty: bool = None
    adaptiveShape: bool = None
    variadic: bool = None
    scalarBroadcast: int = None
    transformable: bool = None
    connected: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    offlineGroup: OfflineOutputGroup | None = Field(default=None, exclude_if=lambda value: value is None)


class NodeDescriptor(Model):
    microphoneInput: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    lookaheadFrames: int = Field(default=None, exclude_if=lambda value: value is None)
    displayName: str = None
    warning: str = None
    transforms: OutputTransforms = Field(default_factory=dict, exclude_if=lambda value: not value)
    transformGroups: TransformGroups = Field(default=None, exclude_if=lambda value: not value)
    transformStepShapes: dict[str, list[list[int]]] = Field(default_factory=dict, exclude_if=lambda value: not value)
    workspaceSide: Literal["left", "right"] = None
    managedBy: str = None
    managedRoute: str = None
    id: str
    type: str
    elements: list[ElementDescriptor]
    ports: list[PortDescriptor]
    children: list["NodeDescriptor"] = None


class Snapshot(Model):
    roomId: str = None
    graph: Graph
    nodes: list[NodeDescriptor]


class GraphState(Snapshot):
    """A snapshot with the revision it describes, for clients resynchronising over HTTP."""
    revision: int


# --- Catalog: how the editor presents each node type ----------------------------------------------------

ControlKind = Literal["port", "slider", "switch", "select", "segmented", "axis", "text", "color", "interval", "array", "shape", "number-list",
                      "curve", "reference", "node-reference", "sequence", "expression", "clustering", "blend", "stack", "table_mapping", "offline-result", "motion-path", "managed"]
Scale = Literal["linear", "logarithmic"]


class Bounds(Model):
    """Limits of a field that follow another field's value (e.g. a frequency range bounded by the sample rate)."""
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    source: str = Field(alias="from")
    min: float
    max: float


class FieldCondition(Model):
    field: str
    value: str | bool | float


class FieldUi(Model):
    name: str
    control: ControlKind
    label: str = None
    unit: str = None
    scale: Scale = None
    min: float = None
    max: float = None
    step: Annotated[Finite, Field(gt=0)] = None
    item: Literal["reference", "node", "token"] = None
    nodeTypes: list[str] = None
    rebuild: bool = None
    bounds: Bounds = None
    matchInput: str = None
    ordered: bool = None
    permutation: bool = None
    hidden: bool = None
    visibleWhen: FieldCondition = None
    portsPrefix: str = None
    channels: list[str] = None
    addPort: str = None


class ViewUi(Model):
    kind: Literal["bars", "count-bars", "history", "waveform", "track-waveform", "segmented-array", "rgb-timeline", "sequence-grid", "color", "lights", "trigger", "meter", "playlist", "clustering", "cluster-scatter", "scatter", "angle", "segment-groups", "note-circle"]
    data: str = None
    colors: str = None
    status: str = None
    visibleWhen: FieldCondition = None
    label: str = None
    series: list[str] = None
    open: bool = None
    unit: str = None
    xScale: Scale = None
    xMinField: str = None
    xMaxField: str = None
    frameAxis: Literal[0] = None

    @model_validator(mode='after')
    def validate_scatter_ports(self):
        if self.kind == 'scatter' and (not self.data or not self.status):
            raise ValueError('Scatter views require data and calibration status ports')
        return self


class NodeUi(Model):
    """A node class's `ui` attribute: its title, help text, one control per constructor parameter and its views."""
    title: str
    description: str
    category: str
    fields: list[FieldUi]
    views: list[ViewUi]
    monitorOutputs: dict[str, str] | None = None
    actions: list[Literal["start", "stop", "recalibrate"]] = None


class CatalogNode(NodeUi):
    type: str
    mapEligible: bool
    roomOnly: bool = False


# --- Player and generation ---------------------------------------------------------------------------

class Track(Model):
    id: str
    title: str
    artist: str
    duration: float
    loaded: bool
    downloadState: Literal["queued", "downloading", "ready", "failed"]


class PlayerState(Model):
    nodeId: str
    tracks: list[Track]
    loading: bool
    activeTrackId: str | None
    playing: bool
    position: float
    duration: float


class SearchTrack(Model):
    id: str
    title: str
    artist: str
    duration: float


class PlayerResults(Model):
    nodeId: str
    query: str
    tracks: list[SearchTrack]


class GenerationState(Model):
    status: Literal["idle", "running", "complete", "cancelled", "error"]
    message: str
    nodes: int
    mode: Literal["generate", "edit"]


class PreviewNode(Model):
    id: str
    type: str
    ports: list[PortDescriptor]


class GenerationPreview(Model):
    graph: Graph
    nodes: list[PreviewNode]


# --- Server events -------------------------------------------------------------------------------------

class StateUpdate(Model):
    """An element value, a node's new descriptor, or a batch of node positions."""
    nodeId: str = None
    element: str = None
    value: Any = None
    node: NodeDescriptor = None
    positions: dict[str, Position] = None


class GraphPatch(Model):
    """Changes since revision `base`: rebuild each list from its id order, preferring the items sent here."""
    base: int
    nodeOrder: list[str]
    connectionOrder: list[str]
    nodes: list[GraphNode]
    connections: list[Connection]
    descriptors: list[NodeDescriptor]


class HistoryUpdate(Model):
    canUndo: bool


class StreamValue(Model):
    nodeId: str
    element: str
    value: Any


class Frame(Model):
    sequence: int
    values: list[StreamValue]
    players: list[PlayerState]


class Ack(Model):
    command: str
    result: Any


class Error(Model):
    message: str
    nodeId: str = None
    processing: bool = None


EVENTS = {
    "templates.changed": Model,
    "graph.snapshot": Snapshot, "graph.patch": GraphPatch, "state.update": StateUpdate, "history.update": HistoryUpdate, "frame": Frame,
    "player.update": PlayerState, "jev.update": GenerationState,
    "jev.preview": GenerationPreview, "ack": Ack, "error": Error,
}


# --- Commands ------------------------------------------------------------------------------------------

class Command(Model):
    # Consecutive edits of one gesture share a group and undo together; arrange moves skip history.
    historyGroup: int | None = None
    recordHistory: bool = True


class Empty(Command):
    pass


class NodeIds(Command):
    nodeIds: list[str] = Field(min_length=1)


class GraphPaste(Command):
    graph: Graph
    position: Position


class GraphLoad(Command):
    roomId: str | None = None
    playerId: str | None = None
    roomOnly: bool = False
    graph: Graph | LegacyTemplate


class GraphRestore(Command):
    graph: Graph


class GraphMove(Command):
    positions: dict[str, Position]


class NodeType(Command):
    nodeType: str


class NodeAdd(Command):
    nodeType: str
    nodeId: str | None = None
    position: Position = [0, 0]
    parameters: dict[str, Any] = {}
    connections: list[Connection] = []


class NodeRef(Command):
    nodeId: str


class NodeConfigure(Command):
    nodeId: str
    parameters: dict[str, Any]
    transforms: OutputTransforms | None = None
    transformGroups: TransformGroups | None = None


class ConnectionAdd(Command):
    source: Endpoint
    target: Endpoint
    connectionId: str | None = None


class ConnectionRemove(Command):
    connectionId: str


class SubgraphUpdate(Command):
    nodeId: str
    previous: SubgraphDefinition | None = None
    subgraph: SubgraphDefinition
    configureChild: str | None = None
    connect: ConnectionAdd | None = None
    disconnect: str | None = None


class ElementSet(Command):
    nodeId: str
    element: str
    value: Any


class StreamsUpdate(Command):
    """Changes to the session's streamed ports; adding a stream twice or removing an absent one is harmless."""
    add: list[Endpoint] = []
    remove: list[Endpoint] = []


class FrameAck(Command):
    sequence: int


class PlayerPlay(Command):
    nodeId: str
    trackId: str | None = None


class PlayerSeek(Command):
    nodeId: str
    position: Finite


class PlayerSearch(Command):
    nodeId: str
    query: str


class PlaylistTrack(Command):
    nodeId: str
    trackId: str


class JevGenerate(Command):
    prompt: str = Field(min_length=1, max_length=16000)
    mode: Literal["generate", "edit"] = "generate"


COMMANDS = {
    "graph.copy": NodeIds, "graph.paste": GraphPaste, "graph.load": GraphLoad,
    "graph.move": GraphMove, "graph.restore": GraphRestore, "graph.undo": Empty,
    "node.describe": NodeType, "node.add": NodeAdd, "node.remove": NodeRef,
    "node.configure": NodeConfigure, "node.start": NodeRef, "node.stop": NodeRef, "node.recalibrate": NodeRef,
    "connection.add": ConnectionAdd, "connection.remove": ConnectionRemove, "element.set": ElementSet,
    "subgraph.update": SubgraphUpdate,
    "subgraph.group": NodeIds,
    "streams.update": StreamsUpdate, "frame.ack": FrameAck,
    "player.play": PlayerPlay, "player.pause": NodeRef, "player.seek": PlayerSeek, "player.search": PlayerSearch,
    "playlist.add": PlaylistTrack, "playlist.remove": PlaylistTrack,
    "jev.generate": JevGenerate, "jev.cancel": Empty,
}


def parse_command(kind, payload):
    """Validate a command where it enters; handlers receive every field, defaults filled in."""
    if kind not in COMMANDS:
        raise ValueError(f"Unknown route: {kind}")
    return COMMANDS[kind].model_validate(payload).model_dump()
