from .fixture_signal_node import FixtureSignalNode
from backend.nodes.online.motion.fixture_positions import FixturePositionOutputs


class MovingHeadBeamNode(FixturePositionOutputs, FixtureSignalNode):
    """Stream a room fixture's aim, dimmer and RGB inputs."""

    nodeName = 'MovingHeadBeam'
    fixture_kind = 'moving_head_beam'
    input_shapes = {'pan': (1,), 'tilt': (1,), 'dimmer': (1,), 'color': (3,)}
    ui = {
        'title': 'Moving-head beam',
        'description': 'Aim a narrow beam. Pan and tilt use degrees, dimmer uses 0–1, and color uses RGB 0–255.',
        'category': 'visual',
        'fields': [
            {'name': 'pan', 'control': 'port', 'label': 'Pan (°)'},
            {'name': 'tilt', 'control': 'port', 'label': 'Tilt (°)'},
            {'name': 'dimmer', 'control': 'port', 'label': 'Dimmer'},
            {'name': 'color', 'control': 'port', 'label': 'RGB color'},
        ],
        'views': [],
    }

    def __init__(self, pan=None, tilt=None, dimmer=None, color=None, alias=None, positions=None):
        super().__init__(alias)
        self.add_position_output(positions)
        self.pan = self.signal('pan', pan, [0])
        self.tilt = self.signal('tilt', tilt, [0])
        self.dimmer = self.signal('dimmer', dimmer, [0])
        self.color = self.signal('color', color, [255, 255, 255])

    @classmethod
    def scalar_broadcast_shapes(cls, parameters):
        return {'pan': (1,), 'tilt': (1,)}
