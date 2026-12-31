
from backend.nodes.online.broadcast.broadcast_fraction import BroadcastFractionNode
from backend.nodes.online.trigger.trigger import TriggerNode
from backend.nodes.online.function.outbounds_fct import OutboundsFctNode
from backend.nodes.online.windows_fcts.min_window_fct import MinWindowFct
from backend.nodes.online.pipelines.visual.sliding_amp_gradient import SlidingAmpGradientNode
from backend.nodes.online.pipelines.difference_node import DifferenceNode
from backend.nodes.online.broadcast.broadcast_indexes import BroadcastIndexesNode
from backend.nodes.online.broadcast.broadcast_rescaler import BroadcastRescalerNode
from backend.nodes.online.controllers import ESP32Node
from backend.nodes.online.features.segment_clustering import SegmentClusteringNode
from backend.nodes.online.features import (
    CrestFactorNode,
    EntropyNode,
    MidSideEnergyNode,
    OnsetStrengthNode,
    SpectralCentroidNode,
    SpectralFluxNode,
    ZeroCrossingRateNode,
    SinPeriodicityNode,
)
from backend.nodes.online.function import FunctionNode
from backend.nodes.online.motion.tilt_pan_motion import TiltPanMotionNode
from backend.group_nodes import (
    CenterToEdgeNode,
    EdgeToCenterTriggerNode,
    KickDecayNode,
    SnareDecayNode,
    SinglePeakTriggerNode,
)
from backend.nodes.online.pipelines.amplitudes.amplitude_level_function import AmplitudesLevelFunction
from backend.nodes.online.pipelines.amplitudes.avg_frequencies import AvgFrequenciesNode
from backend.nodes.online.pipelines.amplitudes.avg_amplitudes import AvgAmplitudesNode
from backend.nodes.online.pipelines.amplitudes.linear_amplitude_transformer_node import LinearAmplitudesTransformerNode
from backend.nodes.online.pipelines.amplitudes.freqscaled_amplitude_transformer_node import FreqScaledAmplitudesTransformerNode
from backend.nodes.online.pipelines.amplitudes.fct_amplitude_transformer_node import FctAmplitudesTransformerNode
from backend.nodes.online.pipelines.auditory.filter.band_filter import BandFilterPipelineNode
from backend.nodes.online.pipelines.auditory.filter.high_filter import HighFilterPipelineNode
from backend.nodes.online.pipelines.auditory.filter.low_filter import LowFilterPipelineNode
from backend.nodes.online.pipelines.auditory.rms import RMSPipelineNode
from backend.nodes.online.pipelines.transforms.operator_node import OperatorPipelineNode
from backend.nodes.shared.correlate_node import CorrelateNode
from backend.nodes.shared.similarity_node import SimilarityNode
from backend.nodes.shared.map_value_node import MapValueNode
from backend.nodes.online.pipelines.transforms.dimensional_flattening_node import DimensionalFlatteningNode
from backend.nodes.online.pipelines.transforms.last_axis_split_node import LastAxisSplitNode
from backend.nodes.online.pipelines.transforms.stack_node import StackNode
from backend.nodes.online.pipelines.transforms.cosine_angle_node import CosineAngleNode
from backend.nodes.online.pipelines.transforms.array_reshaper_node import ArrayReshaperNode
from backend.nodes.online.pipelines.transforms.map_subgraph_node import MapSubgraphNode
from backend.nodes.online.pipelines.transforms.blend_node import BlendNode
from backend.nodes.online.pipelines.transforms.clip_node import ClipNode
from backend.nodes.shared.transform_node import TransformNode
from backend.nodes.online.pipelines.transforms.threshold_filter_node import ThresholdFilterNode
from backend.nodes.online.pipelines.transforms.value_transformer import ValueTransformerPipelineNode
from backend.nodes.online.pipelines.visual import RGBAPipelineNode, RollingNode
from backend.nodes.online.playlist_player import SCPlaylistPlayer
from backend.nodes.online.rainbow import GradiantNode, RainbowNode
from backend.nodes.online.buffer import BufferNode
from backend.nodes.online.group_node import GroupNode
from backend.nodes.online.routing_node import RoutingNode
from backend.nodes.online.pipelines import AmplitudesNode, SmoothingNode
from backend.nodes.online.broadcast.broadcast_addition import BroadcastAdditionNode
from backend.nodes.online.routing_node import GatheringNode
from backend.nodes.online.stream import StreamPlayerNode, StreamMicNode
from backend.nodes.online.stream.hs_tasnet_stem_node import HSTasNetStemNode
from backend.nodes.online.stream.music_stems_node import MusicStemsNode
from backend.nodes.online.stream.voice_isolator_node import VoiceIsolatorNode
from backend.nodes.online.visual.leds_node import LedsNode
from backend.nodes.online.visual.moving_head_beam_node import MovingHeadBeamNode
from backend.nodes.online.visual.fixture_group_node import FixtureGroupNode
from backend.nodes.online.visual.fixture_node import FixtureNode
from backend.nodes.online.visual.prism_laser_node import PrismLaserNode
from backend.nodes.online.visual.sol_i_blinder_node import SolIBlinderNode
from backend.nodes.online.visual.festival_fixture_nodes import (
    MovingHeadSpotNode, MovingHeadWashNode, LaserProjectorNode, StrobeFixtureNode, HazerNode, LedVideoPanelNode,
)
from backend.nodes.online.visual.clustering_node import ClusteringNode
from backend.nodes.online.visual.multi_line_chart import MultiLineChartNode
from backend.nodes.online.visual.single_line_chart import SingleLineChartNode
from backend.nodes.online.simple.constant_array import ConstantArrayNode
from backend.nodes.online.pipelines.visual import SingleColorNode
from backend.nodes.online.simple.sin_array import SinArrayNode
from backend.nodes.online.window.window import WindowNode
from backend.nodes.online.windows_fcts.averaged_window_fct import AveragedWindowFct
from backend.nodes.online.windows_fcts.ceil_window_fct import CeilWindowFct
from backend.nodes.online.windows_fcts.decreasing_avg_window_fct import DecreasingAvgWindowFct
from backend.nodes.online.windows_fcts.max_window_fct import MaxWindowFct
from backend.nodes.online.windows_fcts.sum_window_fct import SumWindowFct

from backend.nodes.online.room_audio import RoomAudio

nodes = [
    RoomAudio,
    TriggerNode,
    OutboundsFctNode,
    MinWindowFct,
    SlidingAmpGradientNode,
    DifferenceNode,
    ESP32Node,
    KickDecayNode,
    SnareDecayNode,
    SinglePeakTriggerNode,
    EdgeToCenterTriggerNode,
    CenterToEdgeNode,
    BufferNode,
    GroupNode,
    RoutingNode,
    GatheringNode,
    ConstantArrayNode,
    FunctionNode,
    TiltPanMotionNode,
    SingleColorNode,
    SinArrayNode,
    AmplitudesNode,
    SmoothingNode,
    LowFilterPipelineNode,
    HighFilterPipelineNode,
    BandFilterPipelineNode,
    RMSPipelineNode,
    MidSideEnergyNode,
    ZeroCrossingRateNode,
    SinPeriodicityNode,
    CrestFactorNode,
    EntropyNode,
    SpectralFluxNode,
    OnsetStrengthNode,
    SegmentClusteringNode,
    SpectralCentroidNode,
    WindowNode,
    AveragedWindowFct,
    CeilWindowFct,
    DecreasingAvgWindowFct,
    MaxWindowFct,
    SumWindowFct,
    LedsNode,
    FixtureGroupNode, FixtureNode,
    MovingHeadBeamNode, MovingHeadSpotNode, MovingHeadWashNode, LaserProjectorNode, PrismLaserNode, SolIBlinderNode,
    StrobeFixtureNode, HazerNode, LedVideoPanelNode,
    ClusteringNode,
    MultiLineChartNode,
    SingleLineChartNode,
    RainbowNode,
    GradiantNode,
    BroadcastAdditionNode,
    RollingNode,
    ValueTransformerPipelineNode,
    OperatorPipelineNode,
    CorrelateNode,
    SimilarityNode,
    MapValueNode,
    DimensionalFlatteningNode,
    LastAxisSplitNode,
    StackNode,
    CosineAngleNode,
    ArrayReshaperNode,
    MapSubgraphNode,
    BlendNode,
    ClipNode,
    TransformNode,
    ThresholdFilterNode,
    AvgFrequenciesNode,
    AvgAmplitudesNode,
    LinearAmplitudesTransformerNode,
    FreqScaledAmplitudesTransformerNode,
    FctAmplitudesTransformerNode,
    AmplitudesLevelFunction,
    StreamPlayerNode,
    HSTasNetStemNode,
    MusicStemsNode,
    VoiceIsolatorNode,
    StreamMicNode,
    SCPlaylistPlayer,
    RGBAPipelineNode,
    BroadcastFractionNode,
    BroadcastIndexesNode,
    BroadcastRescalerNode,
]
